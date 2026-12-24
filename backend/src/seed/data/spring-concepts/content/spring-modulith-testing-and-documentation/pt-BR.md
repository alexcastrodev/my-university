---
version: 1.1
updatedAt: 2026-12-24
title: "Spring Modulith: Testes e Documentação"
summary: "Um teste que sobe só o módulo de pedidos, sem o de e-mail. Como testar um módulo por vez, esperar um evento assíncrono sem Thread.sleep, e gerar o diagrama do sistema a partir do código."
---
## Objective

O `@SpringBootTest` sobe a aplicação inteira, mesmo para testar uma parte pequena. Com o [Spring Modulith](spring-modulith-application-modules-and-verification), você sobe **só um módulo**:

```java
package shop.orders;                       // o pacote diz qual módulo subir

@ApplicationModuleTest
class OrdersModuleTests {

    @Autowired OrderService orders;

    @Test
    void publishes(AssertablePublishedEvents events) {
        orders.place("book");

        assertThat(events)
            .contains(OrderPlaced.class)
            .matchingValue(OrderPlaced::item, "book");
    }
}
```

Neste teste, o listener do módulo `mail` nem existia.

Esta lição mostra três coisas: testar um módulo, esperar algo assíncrono, e gerar documentação a partir do código.

## Use Cases

- Testes de uma aplicação grande que demoram para subir.
- Testar se um evento foi publicado, e se quem escuta reage.
- Ter um diagrama que nunca fica velho.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e Spring Modulith 2.2. Você precisa da dependência `spring-modulith-starter-test`.

### Se o módulo precisa de outro

O teste não sobe: falta um bean. Há duas saídas:

```java
@ApplicationModuleTest
class ReportModuleTests {
    @MockitoBean OrderService orders;      // do outro módulo
}
```

| Jeito | Quando |
|---|---|
| `@MockitoBean` | Você quer testar só este módulo |
| `@ApplicationModuleTest(mode = BootstrapMode.DIRECT_DEPENDENCIES)` | Você quer os de verdade juntos |

Com `DIRECT_DEPENDENCIES`, só sobem os módulos cujos beans você injeta. No meu teste, um módulo que só **escuta** um evento do outro subiu sozinho.

Se você precisa de 5 mocks para subir um módulo, é sinal de que ele depende demais dos outros.

### Esperando sem `Thread.sleep`

O listener roda em outra thread. Quanto esperar? De menos, e o teste falha às vezes. De mais, e ele fica lento. O `Scenario` espera só o necessário:

```java
@Test
void waitsForTheEvent(Scenario scenario) {
    scenario.stimulate(() -> orders.place("pen"))
        .andWaitForEventOfType(OrderPlaced.class)
        .matching(event -> event.item().equals("pen"))
        .toArrive();
}
```

Levou 108 ms. E para testar quem **escuta**, você mesmo publica o evento, sem precisar do outro módulo:

```java
@Test
void sendsMail(Scenario scenario) {
    scenario.publish(new OrderPlaced(42, "cup"))
        .andWaitForStateChange(() -> mailbox.contains("cup"))
        .andVerify(sent -> assertThat(sent).isTrue());
}
```

O `mailbox` aqui é um serviço de e-mail falso do teste. Para um evento, use `andWaitForEventOfType`. Para o efeito em alguma coisa, use `andWaitForStateChange`.

### Documentação a partir do código

```java
@Test
void writesDocumentation() {
    new Documenter(ApplicationModules.of(App.class)).writeDocumentation();
}
```

Ele cria arquivos em `target/spring-modulith-docs`:

| Arquivo | Tem |
|---|---|
| `components.puml` | O diagrama com todos os módulos |
| `module-orders.puml` | O diagrama de um módulo |
| `module-orders.adoc` | Uma tabela com os serviços e eventos dele |

O diagrama mostrou que `Mail` "listens to" (escuta) `Orders`. Como ele sai do código, está sempre certo.

### Se o seu teste parou de compilar

Na versão 2.2, esta forma foi removida:

```java
// até a 2.1
.matching(OrderPlaced::item, "book")
// da 2.2 em diante
.matchingValue(OrderPlaced::item, "book")
```

O `matchingValue` também existe na 2.1, então você pode trocar antes de atualizar.

## Trade-offs

- **Não substitui um teste completo**: tenha alguns com `@SpringBootTest`, para ver todos os módulos juntos.
- **O teste também confere a estrutura**: se os módulos estão mal organizados, ele falha antes de rodar. Isso é bom, mas a mensagem pode surpreender.
- **O banco continua necessário**: se o módulo salva dados, use [Testcontainers](spring-boot-test-slices-testcontainers-and-service-connection).
- **Os diagramas são em PlantUML**: você precisa de algo que os desenhe, como um plugin da IDE.

## Lab

Neste lab a aplicação já está pronta e correta: quem escreve são os testes. Você recebe quatro classes de teste cujos métodos só chamam `fail("TODO-NN: not implemented yet")`. O seu trabalho é testar um módulo por vez, em vez da aplicação inteira, afirmar sobre os eventos que um módulo publica e consome e gerar a documentação de arquitetura direto do código. A ideia central é sentir que `@ApplicationModuleTest` sobe só um módulo, e que isso muda o que você precisa simular.

**O cenário**

Dois módulos em `com.kurz.moduletests`.

- `publishing`: `PublishingService.publish(title)` grava uma linha e publica `ContentPublished`, e `ContentCatalog` é a API de leitura (usa `JdbcClient`).
- `notification`: `NotificationListener` (um `@ApplicationModuleListener`) reage a `ContentPublished` e publica `NotificationSent` com 2 destinatários, e `DigestService` usa o `ContentCatalog`, um bean do outro módulo.
- `PublishingModuleTests` e `NotificationModuleTests`: cada uma fica no pacote do seu módulo e usa `@ApplicationModuleTest`, que sobe só aquele módulo (modo `STANDALONE`).
- `ModularityTests`: já tem o `verify()` e um teste de documentação para completar.

Repare que `NotificationModuleTests` nem sobe o contexto de início: o `DigestService` precisa do `ContentCatalog`, que mora em `publishing`, e esse módulo não é iniciado.

**O que você vai fazer, passo a passo**

1. **Afirmar o evento publicado (TODO-00).** Em `PublishingModuleTests`, chame `publishing.publish("Modular monoliths")` e use o `AssertablePublishedEvents` injetado para conferir que um `ContentPublished` com esse título foi publicado (`assertThat(events).contains(...).matchingValue(ContentPublished::title, ...)`).
2. **Provar que é uma fatia (TODO-01).** Confira que o contexto tem exatamente um `PublishingService` e não contém os beans `digestService` e `notificationListener` do módulo de notificação.
3. **Fazer o contexto de notification subir (TODO-02, primeira parte).** Rode a classe como está, leia por que o contexto não sobe e conserte sem iniciar `publishing`, trocando o bean ausente por um mock com um campo `@MockitoBean`.
4. **Usar o `Scenario` (TODO-02).** Com o `Scenario` injetado, publique um `ContentPublished(42, "Modular monoliths")`, espere um `NotificationSent` cujo título combine e verifique que ele informa 2 destinatários. O listener é assíncrono, e o `Scenario` faz a espera por você, sem `Thread.sleep`.
5. **Testar o digest com o catálogo simulado (TODO-03).** Faça o mock de `recentTitles(3)` devolver `List.of("C", "B", "A")` e afirme que `weeklyDigest()` é `"This week: C, B, A"`.
6. **Gerar a documentação (TODO-04).** Em `ModularityTests`, use `new Documenter(modules).writeDocumentation()`, rode uma vez, olhe `target/spring-modulith-docs` e afirme que existem `components.puml`, um `module-<nome>.puml` e um `module-<nome>.adoc` por módulo e o `all-docs.adoc`.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que um teste de módulo não precisa do banco nem do outro módulo, o que o mock substitui e que o `Scenario` troca o `sleep` por uma espera orientada ao evento.

**Desafios opcionais**

- **TODO-05:** remova o mock e use `@ApplicationModuleTest(mode = BootstrapMode.DIRECT_DEPENDENCIES)`. Quais beans entram no contexto agora, e quanto isso custa quando `publishing` precisa de banco?
- **TODO-06:** abra `target/spring-modulith-docs/module-notification.adoc`, ache as linhas "Bean references" e "Events listened to" e renderize o `components.puml` em qualquer visualizador de PlantUML.

**Pré-requisitos:** módulos e `verify()` (lab de application modules), `@ApplicationModuleListener` (lab de events e publication registry), JUnit 5, AssertJ e Mockito básico.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `mvn test`. Cada teste a completar falha com `TODO-NN: not implemented yet` até você escrevê-lo, e o `NotificationModuleTests` falha logo na subida do contexto.

## Documentation Links

- [Spring Modulith Reference: Integration Testing Application Modules](https://docs.spring.io/spring-modulith/reference/testing.html): `@ApplicationModuleTest`, bootstrap modes, `PublishedEvents`, `Scenario`, execução de testes guiada por mudanças.
- [Spring Modulith Reference: Documenting Application Modules](https://docs.spring.io/spring-modulith/reference/documentation.html): `Documenter`, diagramas C4 e UML, o Application Module Canvas.
- [Spring Modulith Reference: Production-ready Features](https://docs.spring.io/spring-modulith/reference/production-ready.html): o endpoint do actuator e observabilidade.
- [Spring Modulith Reference: Moments](https://docs.spring.io/spring-modulith/reference/moments.html): eventos de passagem do tempo e o `TimeMachine`.
- [Spring Modulith 2.1 GA release notes](https://spring.io/blog/2026/06/11/spring-modulith-2-1-ga-2-0-7-and-1-4-12-released/): testes de módulo combinados com slices do Boot, eventos vistos de todas as threads.
