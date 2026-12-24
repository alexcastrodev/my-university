---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Spring Boot can start the whole application for a test, or only a part of it. This lesson shows how to choose, and how to avoid the main reason for slow suites: starting the application again without need. I measured it.

## Use Cases

- Test a purchase from the service to the database.
- Test only a controller or only a query.
- Discover why the suite takes 15 minutes.

## Deep Dive

I ran everything with Spring Boot 4.2.1 and PostgreSQL 17.

### Choose how much to start

| Annotation | Starts | Use for |
|---|---|---|
| none | nothing: only `new` | business rules |
| `@WebMvcTest(X.class)` | the controller, validation, error handling | routes, JSON, status |
| `@DataJpaTest`, `@JdbcTest` | the database part | queries and mapping |
| `@SpringBootTest` | everything | a complete path, configuration |

Start from the top of the table. If a test does not need Spring, do not use Spring.

### A test with everything

```java
@SpringBootTest
@Import(Database.class)
class SignUpTest {
  @Autowired CustomerService service;
  @Autowired Customers customers;

  @Test
  void savesTheCustomer() {
    service.create("ana@example.com");

    assertTrue(customers.findByEmail("ana@example.com").isPresent());
  }
}
```

And the database, shared by all the test classes:

```java
@TestConfiguration(proxyBeanMethods = false)
class Database {
  @Bean
  @ServiceConnection
  PostgreSQLContainer postgres() {
    return new PostgreSQLContainer("postgres:17");
  }
}
```

`@ServiceConnection` fills in the address, user and password. You do not write a URL.

### Spring keeps the application between classes

Starting is slow, so Spring reuses the same application when the configuration is **identical**. I measured classes with one simple test each:

| Class | Time | New application? |
|---|---|---|
| the first | 3.7 s, with PostgreSQL | yes |
| the same configuration | **0.004 s** | no |
| with a `@MockitoBean` | 0.29 s | **yes** |
| with `properties = "a.b=1"` | 0.18 s | **yes** |

My application is very small. In a real one, each "yes" can cost 5 to 20 seconds. Twenty classes with different mocks are twenty applications.

### How to keep the suite fast

1. Put the common annotations in **one** base class or annotation, and use it in all of them.
2. If several classes need the same mock, declare it in the base class.
3. Avoid `@DirtiesContext`: it throws away the application. Clean the data instead (see `database-testing-lifecycle-and-scope`).
4. To see how many applications start, count the Spring logo in the log of the tests.

### With or without a real server

By default, `@SpringBootTest` does not open a port. With `webEnvironment = RANDOM_PORT`, there is a real server, and the test makes HTTP calls. Use it when the server matters: filters, error page, headers. In this mode, `@Transactional` in the test does **not** undo what the server saved (see `database-testing-prerequisites-and-transactions`).

## Trade-offs

- **A slice does not prove that the parts fit together.** Have at least one `@SpringBootTest`.
- **`@MockBean` no longer exists.** It was removed in Spring Boot 4. Use `@MockitoBean`.
- **The test must be in a package below the main class.** Spring looks for the configuration going up from the package of the test.

## Lab

In this lab you get a Spring Boot application **already built and working** (`OrderService`, `InventoryService`, `InventoryListener` and `GreetingController`) and two test classes with methods that fail on purpose. Your job is to write two different kinds of test against the same application: a full-context `@SpringBootTest` and a narrow `@WebMvcTest` slice. The core idea is to see for yourself when each one is the right tool: the slice is cheap and tests one layer in isolation, while the full context is the only one that proves the beans really collaborate.

**The scenario**

Placing an order updates the stock, but without one bean calling the other.

- `OrderService.placeOrder(order)`: only publishes an `OrderPlacedEvent`. It never talks to `InventoryService`.
- `InventoryListener`: an `@EventListener` that reacts to the event and calls `InventoryService.reserve(...)`. It runs synchronously on the publishing thread, so by the time `placeOrder` returns the stock has already changed.
- `InventoryService`: in-memory stock (`widget` at 100 and `gadget` at 50). `reserve` throws `IllegalArgumentException` for an unknown product and `IllegalStateException` when stock is short.
- `GreetingController`: `GET /greeting` returns "Hello, Kurz!" and has no collaborators.
- `OrderPlacingIntegrationTest` (`@SpringBootTest`) and `GreetingControllerSliceTest` (`@WebMvcTest(GreetingController.class)`) are the tests to complete.

**What you will do, step by step**

1. **Prove the chain end to end (TODO-00).** In `OrderPlacingIntegrationTest`, call `orderService.placeOrder(new Order("widget", 10))` and check that `inventoryService.getStock("widget")` is now 90. It only works because the full context wires event, listener and service as the same instances you autowired. A `@WebMvcTest` slice would not even load `InventoryListener`.
2. **Prove the cumulative effect (TODO-01).** Place two orders of 5 units of "gadget" and check the stock going from 50 to 45 and then to 40. This shows state changed by one bean is seen by another, because they all share the same cached context.
3. **Test the endpoint through the slice (TODO-03).** In `GreetingControllerSliceTest`, do `GET /greeting` with `MockMvc`, check `status().isOk()` and the body "Hello, Kurz!" with `content().string(...)`.
4. **Prove what the slice does not load (TODO-04).** Check that `applicationContext.getBeanNamesForType(InventoryService.class)` has length 0. The controller does not depend on the service, so the slice never loads it: choosing between `@SpringBootTest` and a slice is not only about speed, it is about which beans end up under test.

**How you know you are done**

`mvn test` is all green. You can explain why the stock test would make no sense with a mock `InventoryService`, and why the slice tests only one layer but starts much faster.

**Optional challenges**

- **TODO-02:** check that `orderService.placeOrder(new Order("unknown", 1))` throws `IllegalArgumentException`. Since `@EventListener` is synchronous by default, the exception from `reserve` travels back through `publishEvent(...)` to your call.

**Prerequisites:** the Spring REST API Testing with MockMvc lab (`@WebMvcTest`, `MockMvc`) and reading `OrderService`, `InventoryService`, `InventoryListener`, `OrderPlacedEvent` and `GreetingController` in `src/main/java` before writing any test.

**How to run it:** clone the repository, go into `testing-concepts/spring-boot-testing` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/spring-boot-testing test`). The test methods start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- [Testing Spring Boot Applications — Spring Boot reference](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html) — doc
- [Test slices auto-configuration (`@WebMvcTest`, `@DataJpaTest`, …)](https://docs.spring.io/spring-boot/appendix/test-auto-configuration/index.html) — doc
- [`@MockitoBean` / `@MockitoSpyBean` (replaces `@MockBean`) — Spring Framework](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-spring/annotation-mockitobean.html) — doc
- [JUnit in Action, 3rd Ed. — Ch. 17, "Testing Spring Boot applications," pp. 337–357 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
