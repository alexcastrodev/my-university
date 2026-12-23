---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Find out that a change in an API breaks someone before publishing it. In consumer-driven contract testing, whoever uses the API writes down exactly what it uses. Whoever offers the API runs these contracts in its own pipeline.

## Use Cases

- A team renames a field and discovers in production who used it.
- The integration environment with ten services is always broken, and nobody trusts it.
- Knowing which fields of an old API can be removed.

## Deep Dive

### The gap between the two suites

The service `checkout` tests with a simulated `stock`. The service `stock` tests its own API. Both suites are green, and the integration is broken, because the simulated answer has aged and nobody compares it with the real one. The contract is this comparison.

### 1. The consumer writes what it needs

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

The test calls **your real client** against a server started by Pact. When it passes, it writes a file `target/pacts/checkout-stock.json`. `integerType` means "any integer": the contract is about the format, not about the value 3.

### 2. The provider checks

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

Pact makes the recorded requests to the real service and compares the answers. `@State` prepares the data that the consumer asked for in `given(...)`.

### What breaks and what does not

The same contract against three versions of the provider:

| Answer of the provider | Result |
|---|---|
| `{"sku":"A1","available":42,"warehouse":"LIS"}` | passes: another value and one extra field |
| `{"sku":"A1","quantity":42}` | fails: `Actual map is missing the following keys: available` |
| `{"sku":"A1","available":"42"}` | fails: `Expected '42' (String) to be an integer` |

Adding is allowed. Renaming and changing the type are not, **as long as someone uses the field**. A field that is in no contract can be removed without fear.

### 3. Exchange the contracts

A folder in the repository is enough to begin. With several teams, use a **Pact Broker**, a service that stores the contracts and the results. Before publishing, each pipeline asks it whether that version is compatible with what is in production:

```
pact-broker can-i-deploy --pacticipant stock --version $GIT_SHA --to-environment production
```

It is this question, and not the test itself, that prevents the broken deploy.

### Mistakes that spoil the contract

- **Requiring exact values.** The contract breaks whenever the data changes. Use the formats (`integerType`, `stringType`).
- **Listing all the fields of the answer.** Write only the ones your code reads. Otherwise you block changes that do not affect you.
- **Testing the rules of the other service.** Whether the stock is correct is a matter for the tests of `stock`.

### And OpenAPI?

An OpenAPI document says what the provider **offers**. A contract says what each consumer **uses**. Comparing two versions of the OpenAPI also finds incompatible changes, with less work, but it does not say whether anyone would be affected. For a public API, with consumers you do not know, OpenAPI is the only viable way.

## Trade-offs

- **It requires both teams.** If the provider does not run the contracts, the file is only documentation.
- **It does not replace every integration test.** Timeouts, authentication and network are left out. Keep a few tests with everything connected.
- **It brings little with two services and pays off with many.** In a monolith, or with a single team that publishes everything together, a common test is enough.
- **For messages, it also works.** Pact checks the body of an event in a queue, which usually has no schema at all.

## Documentation Links

- [Pact: introduction](https://docs.pact.io/) - doc
- [Pact JVM: JUnit 5 consumer](https://docs.pact.io/implementation_guides/jvm/consumer/junit5) - doc
- [Pact Broker: can-i-deploy](https://docs.pact.io/pact_broker/can_i_deploy) - doc
- [Ian Robinson, "Consumer-Driven Contracts: A Service Evolution Pattern"](https://martinfowler.com/articles/consumerDrivenContracts.html) - doc
