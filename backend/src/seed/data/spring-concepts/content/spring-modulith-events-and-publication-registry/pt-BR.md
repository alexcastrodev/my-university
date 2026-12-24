---
version: 1.1
updatedAt: 2026-12-24
title: "Spring Modulith: Eventos e o Event Publication Registry"
summary: "Matei a aplicação entre salvar o pedido e mandar o e-mail. Quando ela voltou, o e-mail foi enviado. Como o Spring Modulith guarda os eventos no banco, para que nenhum se perca."
---
## Objective

Um [evento comum do Spring](spring-application-events) vive na memória. Se a aplicação morre depois de salvar o pedido e antes de mandar o e-mail, ninguém mais o manda.

O Spring Modulith guarda cada evento em uma tabela, **na mesma transação** do pedido. Salvei um pedido, matei o processo, e liguei de novo:

| Momento | Pedido | Evento na tabela |
|---|---|---|
| Processo morto | Salvo | `PROCESSING` |
| Ligado de novo | Salvo | **`COMPLETED`**, e-mail enviado |

Esta lição mostra como ligar isso, e o que fazer quando um listener falha.

## Use Cases

- E-mails, notas e avisos que não podem se perder.
- Integrações com um serviço externo que às vezes está fora do ar.
- Ter uma lista do que falhou.

## Deep Dive

Rodei tudo com Spring Boot 4.2, Spring Modulith 2.2 e PostgreSQL 18.

### Ligando

Adicione a dependência `spring-modulith-starter-jdbc`, e deixe que ele crie a tabela:

```properties
spring.modulith.events.jdbc.schema-initialization.enabled=true
```

Em produção, prefira criar a tabela com a sua ferramenta de migração.

### O listener

```java
@Component
class MailListener {
    @ApplicationModuleListener
    void on(OrderPlaced event) { mail.send(event.item()); }
}
```

O `@ApplicationModuleListener` junta três coisas: roda depois do commit, em outra thread, e em uma transação própria. O listener levava 100 ms, e quem fez o pedido esperou só 47.

### O que fica guardado

| O que aconteceu | Pedido | Situação do evento |
|---|---|---|
| Tudo deu certo | Salvo | `COMPLETED` |
| O listener falhou | Salvo | `FAILED` |
| O pedido falhou | Não salvo | Não há evento |

A última linha é importante: como tudo está na mesma transação, nunca existe um evento de um pedido que não existe.

### Tentando de novo

Ninguém tenta de novo sozinho. Você decide quando:

```java
@Scheduled(fixedDelay = 60_000)
void retry() {
    failed.resubmit(ResubmissionOptions.defaults());   // failed é um FailedEventPublications
}
```

No meu teste, o evento foi de `FAILED` para `COMPLETED`, com 2 tentativas.

E o que estava no meio quando a aplicação morreu? Só ligar de novo **não** resolveu: o evento continuou em `PROCESSING`. É preciso pedir:

```properties
spring.modulith.events.republish-outstanding-events-on-restart=true
```

### O listener pode rodar duas vezes

Se a aplicação morre depois de mandar o e-mail e antes de anotar isso, o e-mail sai de novo. Então o listener precisa aceitar repetição: guarde o id do que já foi feito. Veja [idempotência](/system-design/system-design-concepts/idempotency).

## Trade-offs

- **A tabela cresce**: os eventos concluídos ficam nela. Use `spring.modulith.events.completion-mode=delete`, ou limpe de tempos em tempos.
- **Com várias cópias da aplicação**: reenviar ao ligar faz cada cópia reenviar. Prefira a tarefa agendada, com um lock para que só uma rode.
- **Mudar a classe do evento**: os eventos guardados têm o formato antigo. Acrescente campos, e evite remover ou renomear.
- **É o [padrão outbox](/system-design/system-design-concepts/outbox-pattern)**: pronto, para dentro de uma aplicação. Para outros serviços, o evento ainda precisa ir para uma fila.

## Lab

Neste lab você recebe dois módulos (`publishing` e `notification`) ligados por um evento, mas com o fluxo frágil: o serviço de publicação ainda não existe e o listener roda dentro da transação de quem publica. O seu trabalho é fazer a integração sobreviver a falhas. A ideia central é sentir que a transação de publicação nunca deve depender de o lado da notificação estar no ar, e que uma notificação que falhou continua recuperável, porque o Spring Modulith a registrou no Event Publication Registry.

**O cenário**

`publishing` grava conteúdo e publica `ContentPublished`. `notification` reage enviando um e-mail por meio do `MailGateway`, que os testes podem desligar para simular uma queda.

- `PublishingService`: o ponto de entrada, com `publish(String)` ainda por implementar.
- `NotificationListener`: hoje usa `@EventListener`, ou seja, roda síncrono dentro da transação de publicação.
- `MailGateway`: simula um servidor SMTP. Com `setDown(true)` o envio lança `IllegalStateException`.
- `NotificationRecovery`: o que um endpoint de operação ou um job `@Scheduled` chamaria quando o gateway voltasse.
- `EventPublicationRegistryTest`: lê a tabela `event_publication` direto e usa Awaitility, porque o listener correto é assíncrono.

Repare que o `spring-modulith-starter-jdbc` já está no classpath: toda publicação para um listener transacional é gravada em `EVENT_PUBLICATION` na mesma transação dos dados de negócio e depois marcada como `COMPLETED` ou `FAILED`. O teste também não é `@Transactional`, porque o registry só faz seu trabalho com commit ou rollback de verdade.

**O que você vai fazer, passo a passo**

1. **Publicar em uma única transação (TODO-00).** Em `PublishingService.publish(String)`, faça o INSERT em `content` (com `GeneratedKeyHolder` para o id), publique `ContentPublished(id, title)` e só depois aplique a regra tardia: se o título contiver "spam", lance `IllegalArgumentException`. Como a linha do registry nasce na mesma transação, um título rejeitado não pode deixar nem conteúdo nem publicação.
2. **Trocar o listener (TODO-01).** Em `NotificationListener`, troque `@EventListener` pelo listener padrão de integração do Spring Modulith: assíncrono, depois do commit, em transação própria e rastreado pelo registry. Assim uma queda do e-mail não derruba a publicação e a entrega falha fica como `FAILED`.
3. **Reenviar o que falhou (TODO-02).** Em `NotificationRecovery.retryFailed()`, use `FailedEventPublications` com `ResubmissionOptions.defaults()` para ressubmeter toda publicação `FAILED`.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar o ciclo de vida de uma linha em `event_publication` (criada no commit, `COMPLETED` se o listener acabou, `FAILED` se lançou) e por que um rollback não deixa nem conteúdo nem publicação.

**Desafios opcionais**

- **TODO-03:** configure `spring.modulith.events.completion-mode=delete` e adapte os testes: como fica a tabela depois de uma entrega com sucesso? Tente também `archive`.
- **TODO-04:** troque o listener por um `@TransactionalEventListener` simples. Os testes continuam passando, porque o registry rastreia qualquer listener transacional. Logue o nome da thread para ver o que o listener de integração do Modulith acrescenta (assíncrono e uma transação nova).

**Pré-requisitos:** `@TransactionalEventListener` e fases de transação (lab de application events), módulos e verificação do Modulith (lab anterior) e JDBC básico com `JdbcClient`.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `mvn test`. No começo `publish()` lança `UnsupportedOperationException` e `retryFailed()` também, então os testes marcados com o número de cada TODO no `@DisplayName` ficam vermelhos até você resolvê-los.

## Documentation Links

- [Spring Modulith Reference: Working with Application Events](https://docs.spring.io/spring-modulith/reference/events.html): `@ApplicationModuleListener`, o Event Publication Registry, ciclo de vida, reenvio, modos de conclusão, externalização.
- [Spring Modulith Reference: Appendix](https://docs.spring.io/spring-modulith/reference/appendix.html): DDL do registry por banco e todas as propriedades `spring.modulith.events.*`.
- [Spring Modulith Javadoc: FailedEventPublications](https://docs.spring.io/spring-modulith/docs/current/api/org/springframework/modulith/events/FailedEventPublications.html): API de reenvio adicionada na 2.0.
- [Oliver Drotbohm: Spring Modulith 2.0 GA](https://spring.io/blog/2025/11/21/spring-modulith-2-0-ga-1-4-5-and-1-3-11-released/): release notes do ciclo de vida das publicações e do staleness monitor.
- [Spring Modulith 2.1 GA release notes](https://spring.io/blog/2026/06/11/spring-modulith-2-1-ga-2-0-7-and-1-4-12-released/): externalização via outbox (Namastack, JobRunr) e eventos vistos de todas as threads nos testes.
- [Dan Vega: Introduction to Spring Modulith, Modular Monoliths in Spring Boot (video)](https://www.youtube.com/watch?v=xHlDyKVyvig): quebrando um ciclo com eventos e tornando-os duráveis com o registry.
