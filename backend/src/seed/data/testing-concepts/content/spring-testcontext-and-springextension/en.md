---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

When a test uses Spring, it needs the **context**: the set of ready-made objects (the beans) that Spring creates and connects. Creating it is slow, so Spring keeps it and reuses it in the next classes:

| Test class | Time | Contexts created |
|---|---|---|
| The first `@SpringBootTest` | 1,610 ms | 1 |
| The second, the same | **15 ms** | 1 |
| The third, with one `@MockitoBean` | 273 ms | **2** |

A small detail in the annotation made Spring create another one. In a large project, this repeats dozens of times.

This lesson shows how the reuse works, and how not to lose it.

## Use Cases

- Tests that get slower with each class.
- The error `too many clients already`, which only appears when everything runs together.
- Testing a few beans without starting the whole application.

## Deep Dive

I ran everything with Spring Boot 4.2 and PostgreSQL 18, in a small application. In yours, each context probably takes some seconds.

### The smallest test with Spring

```java
@SpringJUnitConfig(CartTests.Config.class)
class CartTests {

    @Configuration
    static class Config {
        @Bean Cart cart() { return new Cart(); }
    }

    @Autowired Cart cart;

    @Test
    void startsEmpty() {
        assertEquals(0, cart.total);
    }
}
```

`@SpringJUnitConfig` tells JUnit to ask Spring for the context, and Spring fills in the `@Autowired`. In old code you will see the two separate annotations, `@ExtendWith(SpringExtension.class)` and `@ContextConfiguration`. They do the same. `@SpringBootTest` already includes this.

### What makes it create another context

Spring compares the configuration of the classes. If **anything** is different, it creates another one:

| Difference | New context? |
|---|---|
| None | No |
| `@MockitoBean` of something that the other does not have | Yes |
| `properties = "x=1"` | Yes, one for each value |
| Different active profile | Yes |
| `@DirtiesContext` | Yes: it throws the current one away, and the next class pays |

The solution is to have few combinations. Put the common ones in a base class or in a single annotation of yours:

```java
@SpringBootTest
@ActiveProfiles("test")
abstract class IntegrationTest {
    @MockitoBean MailSender mail;      // the same for everybody
}
```

### `too many clients already`

The contexts stay open until the end, and each one has its own connections to the database. I created classes with different configurations:

| Contexts open | Connections |
|---|---|
| 5 | 31 |
| 10 | 68 |
| 13 | 96 |
| 14 | **`FATAL: sorry, too many clients already`** |

PostgreSQL accepts 100 by default. The class that fails is not the guilty one: it was only the 14th. That is why it passes alone.

A test uses one connection at a time, or a little more. So reduce the limit of each context:

```properties
# src/test/resources/application-test.properties
spring.datasource.hikari.maximum-pool-size=2
```

With this, 18 contexts used 33 connections, and everything passed.

### The state passes from one test to another

The context is the same, so the bean is the same. In one test I added 10 to the cart. In the next one, the total started at 10, and not at 0. Beans should not keep data like this. If it is unavoidable, clean it in `@BeforeEach`, which is much cheaper than `@DirtiesContext`.

## Trade-offs

- **Not everything needs Spring**: to test a rule, create the object with `new`. It takes less than 1 ms.
- **`@MockitoBean` is practical and costs a context**: gather the mocks in one place.
- **`@DirtiesContext` hides the problem**: it makes the suite slower, instead of solving who left dirt behind.
- **Starting only a part**: `@WebMvcTest` and `@DataJpaTest` start faster, and each is one more context. See [testing Spring Boot](/spring-concepts/spring-boot-test-slices-testcontainers-and-service-connection).

## Lab

In this lab you get `MessageService` and `AppConfig` **already built and working**. Your job is to write four ordered tests in `MessageServiceContextLifecycleTest` that tell one continuous story. The core idea is to feel that the Spring TestContext caches and reuses the `ApplicationContext` across test methods with identical configuration, and that `@DirtiesContext` is what forces it to build a new one.

**The scenario**

This is a plain Spring test, with no Spring Boot and no component scanning. The service's mutable state is what makes the leak between tests visible.

- `MessageService`: keeps an in-memory history. `addMessage` appends and `getHistory` returns an unmodifiable view.
- `AppConfig`: Java configuration with the `@Bean messageService()`. The static counter `creationCount` goes up whenever Spring actually calls that method, that is, for every new context.
- `MessageServiceContextLifecycleTest`: uses `@ExtendWith(SpringExtension.class)` and `@ContextConfiguration(classes = AppConfig.class)`. The tests carry `@Order(1)` to `@Order(4)` with `@TestMethodOrder(MethodOrderer.OrderAnnotation.class)` on purpose: the story only makes sense in the order it is written.

**What you will do, step by step**

1. **First test (TODO-00).** Check that `AppConfig.creationCount.get()` is 1 (the context was just built), add a message ("first") and check that the history has 1 entry.
2. **Second test (TODO-01).** Check that the counter is still 1 (no new context) and that the history already contains "first", the message from the previous test. This proves the same context and the same bean instance served both tests. That leak is exactly what `@DirtiesContext` exists to stop.
3. **Dirty the context (TODO-02).** The third test is already annotated with `@DirtiesContext`. Just add another message ("third"). No assert on the counter is needed: its job is to mutate state and mark the context for replacement.
4. **A fresh context (TODO-03).** In the fourth test, check that the counter is now 2 and that the history is empty. If it saw "first" or "third", `@DirtiesContext` would have failed to force a fresh context.

**How you know you are done**

`mvn test` is all green. You can explain why the counter stays at 1 in tests 1 and 2 and only goes to 2 in test 4, and what would break if the test order were not fixed.

**Optional challenges**

- **TODO-04:** add a fifth `@Test` with `@Order(5)` asserting that `messageService.getHistory().add("x")` throws `UnsupportedOperationException`, since `getHistory()` returns an unmodifiable view.

**Prerequisites:** JUnit 5 fundamentals and reading `MessageService` and `AppConfig` in `src/main/java`, especially what `AppConfig.creationCount` counts and when it goes up.

**How to run it:** clone the repository, go into `testing-concepts/spring-testcontext-and-springextension` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/spring-testcontext-and-springextension test`). The four methods start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- [Spring TestContext Framework — Spring Framework docs](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework.html) — doc
- [`@SpringJUnitConfig` / SpringExtension — Spring testing annotations](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-junit-jupiter.html) — doc
- [Context Caching — Spring Framework testing docs](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html) — doc
- [HikariCP configuration reference (`maximum-pool-size`, `minimum-idle`)](https://github.com/brettwooldridge/HikariCP#gear-configuration-knobs-baby) — doc
- [JUnit in Action, 3rd Ed. — Ch. 16, "Testing Spring applications," pp. 311–336 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
