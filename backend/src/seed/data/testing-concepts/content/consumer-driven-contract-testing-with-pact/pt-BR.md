---
version: 1.0
updatedAt: 2026-12-23
title: "Testes de contrato guiados por quem consome, com Pact"
summary: "Quem usa a API grava o que usa, e quem a oferece confere isso no próprio pipeline: um campo a mais passa, um campo renomeado ou com outro tipo é barrado."
---
## Objective

Descobrir que uma mudança em uma API quebra alguém antes de publicá-la. No teste de contrato guiado por quem consome, quem usa a API escreve exatamente o que usa. Quem oferece a API roda esses contratos no próprio pipeline.

## Use Cases

- Um time renomeia um campo e descobre em produção quem o usava.
- O ambiente de integração com dez serviços vive quebrado, e ninguém confia nele.
- Saber quais campos de uma API antiga podem ser removidos.

## Deep Dive

### O vão entre as duas suítes

O serviço `checkout` testa com um `stock` simulado. O serviço `stock` testa a própria API. As duas suítes estão verdes, e a integração está quebrada, porque a resposta simulada envelheceu e ninguém a compara com a real. O contrato é essa comparação.

### 1. Quem consome escreve o que precisa

```java
@ExtendWith(PactConsumerTestExt.class)
@PactTestFor(providerName = "stock")
class StockClientTest {

    @Pact(consumer = "checkout")
    V4Pact available(PactDslWithProvider builder) {
        return builder.given("sku A1 has 3 units")
            .uponReceiving("the stock of A1")
            .path("/stock/A1").method("GET")
            .willRespondWith().status(200)
            .body(new PactDslJsonBody().stringType("sku", "A1").integerType("available", 3))
            .toPact(V4Pact.class);
    }

    @Test
    @PactTestFor(pactMethod = "available")
    void readsTheStock(MockServer server) {
        assertEquals(3, new StockClient(server.getUrl()).available("A1"));
    }
}
```

O teste chama **o seu cliente real** contra um servidor iniciado pelo Pact. Quando passa, ele grava um arquivo `target/pacts/checkout-stock.json`. `integerType` quer dizer "qualquer inteiro": o contrato trata do formato, não do valor 3.

### 2. Quem oferece confere

```java
@Provider("stock")
@PactFolder("pacts")
class StockContractTest {

    @BeforeEach
    void target(PactVerificationContext context) {
        context.setTarget(new HttpTestTarget("localhost", port));
    }

    @TestTemplate
    @ExtendWith(PactVerificationInvocationContextProvider.class)
    void verify(PactVerificationContext context) {
        context.verifyInteraction();
    }

    @State("sku A1 has 3 units")
    void a1() { repository.save(new Item("A1", 3)); }
}
```

O Pact faz as requisições gravadas ao serviço real e compara as respostas. `@State` prepara os dados que quem consome pediu em `given(...)`.

### O que quebra e o que não quebra

O mesmo contrato contra três versões do serviço:

| Resposta do serviço | Resultado |
|---|---|
| `{"sku":"A1","available":42,"warehouse":"LIS"}` | passa: outro valor e um campo a mais |
| `{"sku":"A1","quantity":42}` | falha: `Actual map is missing the following keys: available` |
| `{"sku":"A1","available":"42"}` | falha: `Expected '42' (String) to be an integer` |

Acrescentar pode. Renomear e mudar o tipo não, **desde que alguém use o campo**. Um campo que não está em nenhum contrato pode ser removido sem medo.

### 3. Troque os contratos

Uma pasta no repositório basta para começar. Com vários times, use um **Pact Broker**, um serviço que guarda os contratos e os resultados. Antes de publicar, cada pipeline pergunta a ele se aquela versão é compatível com o que está em produção:

```
pact-broker can-i-deploy --pacticipant stock --version $GIT_SHA --to-environment production
```

É essa pergunta, e não o teste em si, que impede o deploy quebrado.

### Erros que estragam o contrato

- **Exigir valores exatos.** O contrato quebra sempre que os dados mudam. Use os formatos (`integerType`, `stringType`).
- **Listar todos os campos da resposta.** Escreva só os que o seu código lê. Do contrário, você trava mudanças que não afetam você.
- **Testar as regras do outro serviço.** Se o estoque está correto é assunto dos testes do `stock`.

### E o OpenAPI?

Um documento OpenAPI diz o que o serviço **oferece**. Um contrato diz o que cada consumidor **usa**. Comparar duas versões do OpenAPI também acha mudanças incompatíveis, com menos trabalho, mas não diz se alguém seria afetado. Para uma API pública, com consumidores que você não conhece, o OpenAPI é o único caminho viável.

## Trade-offs

- **Exige os dois times.** Se quem oferece não roda os contratos, o arquivo é só documentação.
- **Não substitui todo teste de integração.** Timeouts, autenticação e rede ficam de fora. Mantenha alguns testes com tudo ligado.
- **Vale pouco com dois serviços e compensa com muitos.** Em um monólito, ou com um só time que publica tudo junto, um teste comum basta.
- **Também serve para mensagens.** O Pact confere o corpo de um evento em uma fila, que muitas vezes não tem esquema nenhum.

## Documentation Links

- [Pact: introduction](https://docs.pact.io/) - doc
- [Pact JVM: JUnit 5 consumer](https://docs.pact.io/implementation_guides/jvm/consumer/junit5) - doc
- [Pact Broker: can-i-deploy](https://docs.pact.io/pact_broker/can_i_deploy) - doc
- [Ian Robinson, "Consumer-Driven Contracts: A Service Evolution Pattern"](https://martinfowler.com/articles/consumerDrivenContracts.html) - doc
