---
version: 1.1
updatedAt: 2026-12-24
title: "Spring Modulith: Módulos de Aplicação e Verificação"
summary: "O código compila, os testes passam, e um módulo já está usando o repositório de outro. O Spring Modulith faz um teste falhar quando isso acontece. Como dividir um monolito por pacotes, e manter a divisão."
---
## Objective

Você dividiu a aplicação em pacotes: pedidos, e-mail, estoque. Um mês depois, alguém com pressa usa o repositório de pedidos dentro do e-mail. O Java compila, porque a classe é `public`. Em um ano, tudo depende de tudo.

O **Spring Modulith** faz um teste falhar nesse momento:

```text
- Cycle detected: Slice mail ->
                  Slice orders ->
                  Slice mail
- Module 'mail' depends on non-exposed type
  shop.orders.internal.OrderRepository within module 'orders'!
```

Esta lição mostra como organizar os módulos e como ter esse teste.

## Use Cases

- Um monolito que está ficando difícil de mudar.
- Vários times no mesmo repositório.
- Preparar uma parte para um dia virar um serviço separado.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e Spring Modulith 2.2.

### A regra: cada pacote é um módulo

```text
shop
├── App.java
├── orders                      módulo "orders"
│   ├── OrderService.java       os outros podem usar
│   ├── OrderPlaced.java        os outros podem usar
│   └── internal
│       └── OrderRepository.java   proibido para os outros
└── mail                        módulo "mail"
    └── MailListener.java
```

- Cada pacote logo abaixo do da classe principal é um **módulo**.
- O que está na **raiz** do módulo, os outros podem usar.
- O que está em um **pacote dentro dele**, como `internal`, ninguém mais pode usar, mesmo que seja `public`.

Você não precisa de nenhuma anotação.

### O teste

```java
class ModularityTests {
    @Test
    void verifies() {
        ApplicationModules.of(App.class).verify();
    }
}
```

Ele não sobe a aplicação: só lê as classes compiladas. Falha em dois casos:

| Problema | Exemplo |
|---|---|
| Usar algo interno de outro | `mail` usa o `OrderRepository` |
| Ciclo | `mail` usa `orders`, e `orders` usa `mail` |

### Como corrigir

- **Algo interno**: peça ao outro módulo um método, em uma classe da raiz dele. O `mail` não precisa do repositório, precisa de "quantos pedidos existem".
- **Ciclo**: um dos dois não deveria conhecer o outro. Troque a chamada por um [evento](spring-application-events): `orders` avisa que um pedido foi feito, e `mail` escuta.

### Cuidado: ele só reclama uma vez

Chamei o `verify()` duas vezes na mesma execução, com a estrutura quebrada:

```text
chamada 1: Violations
chamada 2: ok
```

A biblioteca guarda o resultado depois da primeira vez, mesmo quando ele é ruim. No meu projeto, o erro apareceu em **outro** teste, que verificou antes, e o `ModularityTests` passou. O build falhou do mesmo jeito, mas não confie em um teste verde sozinho: olhe o resultado completo.

### Instalando

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.modulith</groupId>
      <artifactId>spring-modulith-bom</artifactId>
      <version>2.2.0</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

Depois adicione o `spring-modulith-starter-core`, e o `spring-modulith-starter-test` com o escopo `test`. A versão acompanha o Spring Boot: 2.1 para o 4.1, e 2.2 para o 4.2.

## Trade-offs

- **Módulos ou microsserviços**: aqui tudo sobe junto, em um processo só, e uma chamada entre módulos é uma chamada de método comum. Você ganha a organização sem o custo da rede.
- **É um teste, e não uma barreira**: quem ignora o teste passa. Coloque-o no CI.
- **Em um projeto antigo, aparecem muitos erros**: use `detectViolations()` para ver a lista, e corrija aos poucos.
- **O banco não é conferido**: um módulo ainda pode ler a tabela de outro com SQL. Combine com o time que cada tabela tem um dono.

## Lab

Neste lab você recebe um monolito Spring Boot organizado por feature que funciona, mas que tem fronteiras frouxas: um ciclo entre módulos e um módulo mexendo no repositório interno do outro. O seu trabalho é transformá-lo num monolito modular cujas fronteiras são conferidas por um teste. A ideia central é sentir que o Spring Modulith trata cada subpacote direto como um módulo, que o pacote base de um módulo é a sua API, e que `verify()` falha quando você viola isso.

**O cenário**

`com.kurz.contentmod` tem dois subpacotes diretos, então o Modulith enxerga dois módulos: `publishing` e `notification`.

- `publishing`: `PublishingService` (publica conteúdo), `ContentRepository` (guarda em memória), `Content`, `ContentPublished` (o evento) e `ContentCatalog` (a leitura que outros módulos podem usar).
- `notification`: `NotificationService` (guarda os envios), `SubscriberRepository` (package-private) e `DigestService`.
- `ModularityTest`: roda `ApplicationModules.of(ContentModApplication.class)` com `verify()` e checagens pontuais, sem subir o Spring.
- `ContentModApplicationTest`: sobe a aplicação e garante que o refactoring não mudou o comportamento.

Dois problemas estruturais: `PublishingService` chama `NotificationService`, que por sua vez recebe um `publishing.Content`, formando um **ciclo**; e `DigestService` injeta direto o `ContentRepository`, que é público e está no pacote base de `publishing`, ou seja, na API do módulo. Rode os testes primeiro e leia a mensagem de `Violations`.

**O que você vai fazer, passo a passo**

1. **Esconder o repositório (TODO-00).** Mova `ContentRepository` para `com.kurz.contentmod.publishing.internal`. Ele continua `public`, porque `PublishingService` ainda o usa. Repare que `DigestService` continua compilando: o erro só aparece ao rodar o `ModularityTest`.
2. **Dar uma API de leitura (TODO-01).** Implemente `ContentCatalog.recentTitles(int)` devolvendo os títulos mais recentes, do mais novo para o mais antigo, e faça o `DigestService` usá-lo no lugar do repositório.
3. **Quebrar o ciclo com um evento (TODO-02).** Em `PublishingService`, publique um `ContentPublished` com `ApplicationEventPublisher` em vez de chamar `NotificationService`, e transforme `NotificationService.notifySubscribers` num `@EventListener` de `ContentPublished`.
4. **Declarar as dependências permitidas (TODO-03).** Crie `notification/package-info.java` com `@ApplicationModule(allowedDependencies = "publishing")`, para que qualquer dependência nova de `notification` em outro módulo faça `verify()` falhar.

**Como saber que terminou**

`mvn test` fica todo verde, incluindo `verify()`. Você consegue explicar por que mover a classe para `internal` a tira da API do módulo, por que o evento desfaz o ciclo e o que o `@ApplicationModule` passa a proteger.

**Desafios opcionais**

- **TODO-04:** mova `ContentPublished` para `publishing.events`, marque o pacote com `@NamedInterface("events")` num `package-info.java` próprio e mude a declaração de notification para `allowedDependencies = {"publishing", "publishing :: events"}`. Depois remova `"publishing"` da lista e leia quais tipos o `verify()` passa a rejeitar.
- **TODO-05:** adicione um terceiro módulo, `analytics`, que conta eventos `ContentPublished`, e imprima `ApplicationModules.of(ContentModApplication.class)` para ver como o Modulith o descreve.

**Pré-requisitos:** pacotes Java e visibilidade `public` vs package-private, beans do Spring e `ApplicationEventPublisher` (lab de application events), JUnit 5 e AssertJ.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `mvn test`. Os testes marcados com o número de cada TODO no `@DisplayName` ficam vermelhos até você resolvê-los, e o `verify()` descreve cada violação na mensagem de erro.

## Documentation Links

- [Spring Modulith Reference: Fundamentals](https://docs.spring.io/spring-modulith/reference/fundamentals.html): módulos de aplicação, pacotes de API vs internos, named interfaces, `@ApplicationModule`, estratégias de detecção.
- [Spring Modulith Reference: Verifying Application Module Structure](https://docs.spring.io/spring-modulith/reference/verification.html): o que o `verify()` verifica e como customizar.
- [Spring Modulith Reference: Appendix](https://docs.spring.io/spring-modulith/reference/appendix.html): matriz de compatibilidade, propriedades de configuração, artefatos.
- [Spring Modulith examples on GitHub](https://github.com/spring-projects/spring-modulith/tree/main/spring-modulith-examples): aplicações de exemplo oficiais.
- [Dan Vega: Introduction to Spring Modulith, Modular Monoliths in Spring Boot (video)](https://www.youtube.com/watch?v=xHlDyKVyvig): passo a passo de um monolito organizado por feature até módulos verificados.
- [danvega/contentmod on GitHub](https://github.com/danvega/contentmod): o código do vídeo, uma branch por passo.
