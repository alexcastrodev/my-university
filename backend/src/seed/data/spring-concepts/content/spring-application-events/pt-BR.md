---
version: 1.1
updatedAt: 2026-12-24
title: "Spring Application Events: @EventListener e @TransactionalEventListener"
summary: "O listener salvou um registro depois do commit. Não houve erro, e o registro não existe. Como usar eventos do Spring para separar partes do sistema, e a diferença entre @EventListener e @TransactionalEventListener."
---
## Objective

Quando um pedido é feito, é preciso mandar um e-mail, atualizar a busca, e contar nos relatórios. Se o `OrderService` chama todo mundo, ele precisa conhecer todo mundo. Com **eventos**, ele só avisa o que aconteceu:

```java
public record OrderPlaced(long id, String item) {}

@Service
class OrderService {
    @Transactional
    public void place(String item) {
        long id = repository.save(item);
        events.publishEvent(new OrderPlaced(id, item));   // avisa, sem saber quem escuta
    }
}

@Component
class MailListener {
    @TransactionalEventListener                           // só depois do commit
    void on(OrderPlaced event) { mail.send(event.item()); }
}
```

A escolha importante é a anotação de quem escuta. Publiquei um evento em uma transação que depois **falhou**:

| Anotação | Foi chamado? |
|---|---|
| `@EventListener` | **Sim**: mandaria o e-mail de um pedido que não existe |
| `@TransactionalEventListener` | Não |

Esta lição mostra quando usar cada uma, e uma armadilha que faz dados sumirem.

## Use Cases

- Mandar um e-mail ou uma notificação depois de salvar.
- Limpar um cache quando algo muda.
- Separar módulos da mesma aplicação.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e PostgreSQL 18.

### As duas anotações

| | `@EventListener` | `@TransactionalEventListener` |
|---|---|---|
| Quando roda | Na hora, no meio da transação | Depois do commit |
| Se lança uma exceção | **Desfaz tudo**, e quem chamou recebe o erro | Só aparece no log. O pedido continua salvo |
| Boa para | Validar e recusar | E-mail, busca, cache |

As duas rodam na **mesma thread**. Com um listener que demorava 500 ms, a chamada levou 505 ms. Um evento não é uma fila.

### Sem esperar: `@Async`

```java
@Async
@TransactionalEventListener
void on(OrderPlaced event) { mail.send(event.item()); }
```

Com `@EnableAsync` na configuração, ele roda em outra thread, e quem fez o pedido não espera.

### A armadilha: salvar depois do commit

Fiz um `@TransactionalEventListener` salvar um registro no banco, sem mais nada:

| | Erro | Registro no banco |
|---|---|---|
| Salvando direto | Nenhum | **Não existe** |
| Em uma transação nova | Nenhum | Existe |

Quando ele roda, a transação já acabou. O Hibernate aceita o objeto, e ninguém o manda para o banco. A solução é abrir outra:

```java
@TransactionalEventListener
@Transactional(propagation = Propagation.REQUIRES_NEW)    // uma transação nova, só para isto
void on(OrderPlaced event) {
    repository.save(new Mail(event.item()));
}
```

### Sem transação, ninguém chama

Se quem publica não tem `@Transactional`, não há commit para esperar. Então o `@TransactionalEventListener` é **ignorado**, sem erro. Se você quer que ele rode nesse caso, use `fallbackExecution = true`.

### Se a aplicação morrer

O evento só existe na memória. Se a aplicação parar entre o commit e o e-mail, o e-mail se perde, e ninguém fica sabendo. Se isso não é aceitável, guarde o evento no banco: veja [os eventos do Spring Modulith](spring-modulith-events-and-publication-registry).

## Trade-offs

- **O código fica mais difícil de seguir**: quem lê o `place` não vê que sai um e-mail. Use entre partes que não deveriam se conhecer, e não para tudo.
- **Só funciona dentro de uma aplicação**: para outro serviço, use uma fila, como o [Kafka](spring-kafka-messaging).
- **A ordem entre os listeners não é garantida**: se um depende do outro, talvez sejam um só. Existe o `@Order`, em último caso.
- **Mande ids, e não entidades JPA**: fora da transação, ler uma associação que não foi carregada dá erro.

## Lab

Neste lab você recebe um serviço que publica conteúdo numa tabela H2 e anuncia cada publicação com um evento, mais quatro listeners que ainda não estão configurados do jeito certo. O seu trabalho é implementar a publicação e escolher a anotação (e a fase) certa de cada listener. A ideia central é sentir que `@EventListener` e `@TransactionalEventListener` com cada `TransactionPhase` decidem o que o listener enxerga quando a transação do publicador faz commit, faz rollback ou nem existe.

**O cenário**

`ContentService` grava linhas na tabela `content` (com `title` `UNIQUE`) e publica um `ContentPublished(id, title)` por linha. Cada listener precisa de uma relação diferente com a transação:

- `TitleValidator`: deve poder vetar uma publicação. Se lançar exceção, o INSERT precisa ser desfeito. Rejeita títulos com "spam".
- `SearchIndexer`: só pode indexar o que realmente foi commitado.
- `RollbackAlerter`: só pode registrar o que teve a transação revertida.
- `DraftNotifier`: reage a `DraftSaved`, publicado por `DraftService`, que roda sem nenhuma transação.

Repare que `publishAll(List)` roda numa única transação: com `["Intro", "Part 2", "Intro"]`, o título duplicado falha depois de dois eventos já terem sido publicados. Os testes usam esse lote para pegar listeners que reagem a trabalho que nunca aconteceu. A classe de teste também não é `@Transactional` de propósito: cada chamada precisa de uma transação real, senão `AFTER_COMMIT` e `AFTER_ROLLBACK` só disparariam no fim do método de teste.

**O que você vai fazer, passo a passo**

1. **Implementar a publicação (TODO-00).** Em `ContentService.publish(String)`, torne o método transacional, faça o INSERT com `jdbc.sql(...).param(...).update(keys, "id")` usando um `GeneratedKeyHolder`, publique `ContentPublished(id, title)` pelo `ApplicationEventPublisher` e devolva o id. O evento tem de sair dentro da transação, é isso que permite aos listeners escolher uma fase.
2. **Deixar o validador vetar (TODO-01).** Anote `TitleValidator.on(...)` de modo que ele rode na thread do publicador, dentro da transação ainda aberta, e sua exceção suba por `publishEvent()`.
3. **Indexar só após o commit (TODO-02).** Em `SearchIndexer.on(...)`, use um listener transacional na fase de commit. Um `@EventListener` simples indexaria títulos de lotes que depois sofrem rollback.
4. **Alertar só após o rollback (TODO-03).** Em `RollbackAlerter.on(...)`, use a fase de rollback (dica: `TransactionPhase`).
5. **Fazer o notifier rodar sem transação (TODO-04).** `DraftNotifier` já é um `@TransactionalEventListener`, mas nunca é chamado, porque `DraftService` publica sem transação. Mantenha-o transacional e faça-o rodar também quando não houver transação.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar, para cada um dos quatro listeners, por que aquela anotação e aquela fase, e o que aconteceria no lote duplicado se o `SearchIndexer` fosse um `@EventListener` comum.

**Desafios opcionais**

- **TODO-05:** adicione `@EnableAsync` à aplicação e `@Async` em `SearchIndexer.on(...)`, e logue `Thread.currentThread().getName()` dentro dele. Qual teste passa a falhar, e o que você precisaria (dica: Awaitility) para testar um listener assíncrono de forma confiável?

**Pré-requisitos:** beans do Spring e injeção por construtor, `@Transactional` e o que um rollback desfaz, e JDBC básico com `JdbcClient`.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `mvn test`. No começo `publish()` lança `UnsupportedOperationException` e os listeners ainda não têm as anotações, então os testes marcados com o número de cada TODO no `@DisplayName` ficam vermelhos até você resolvê-los.

## Documentation Links

- [Spring Framework Reference: Standard and Custom Events](https://docs.spring.io/spring-framework/reference/core/beans/context-introduction.html#context-functionality-events): `ApplicationEventPublisher`, `@EventListener`, condições, ordem, listeners assíncronos.
- [Spring Framework Reference: Transaction-bound Events](https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html): `@TransactionalEventListener`, fases, `fallbackExecution`.
- [Spring Framework Javadoc: TransactionPhase](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/transaction/event/TransactionPhase.html): as quatro fases.
- [Spring Framework Reference: Application Events in tests](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/application-events.html): `@RecordApplicationEvents` e `ApplicationEvents`.
- [Spring Modulith Reference: Working with Application Events](https://docs.spring.io/spring-modulith/reference/events.html): como o `@ApplicationModuleListener` e o Event Publication Registry se apoiam nessas regras.
