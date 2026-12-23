---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A Spring test can start nothing, a part of the application, or all of it. The more it starts, the more it proves and the more it costs. Spring Boot offers **slices** for the middle ground, and Testcontainers puts a real database in the test, instead of an imitation.

A test also needs to give the same answer every time. In 2014, Luo and colleagues analyzed 201 fixes of flaky tests in 51 open source projects. The three most common causes were waiting for something asynchronous (45%), concurrency (20%) and dependency on the order of the tests (12%). The third one is easy to create with Spring, and this concept shows how.

The measurements are from Spring Boot 4.2.1, Testcontainers 2.0.5 and PostgreSQL 18, with a small application: one entity, one repository, one service, one controller.

## Use Cases

- **Testing a controller** (routes, validation, JSON) without a database.
- **Testing queries** on the same database as production.
- **A few end-to-end tests** of the whole application.
- **Making a slow suite faster** without deleting tests.

## Deep Dive

### What each one starts

| Test | Beans | First class | What it proves |
|---|---|---|---|
| plain JUnit, `new PriceService(...)` | 0 | milliseconds | the rule |
| `@WebMvcTest` | 127 | 0.9 s | the web layer |
| `@DataJpaTest` with H2 | 81 | 0.8 s | the mapping, on another database |
| `@DataJpaTest` with PostgreSQL | 81 + container | 3.8 s | the mapping and the queries |
| `@SpringBootTest` with PostgreSQL | 239 | 1.3 s | that everything fits together |

The 3.8 s of the third include loading Testcontainers for the first time. After that, a PostgreSQL container started in about 1 s.

### The web layer

```java
@WebMvcTest(ProductController.class)
class ProductControllerTest {
    @Autowired MockMvcTester mvc;
    @MockitoBean ProductService service;

    @Test
    void returnsTheName() {
        when(service.name("A1")).thenReturn("Pen");

        assertThat(mvc.get().uri("/products/A1"))
            .hasStatusOk()
            .hasBodyTextEqualTo("Pen");
    }
}
```

There was no repository in this context. The service is replaced with `@MockitoBean`, which took the place of `@MockBean`, removed in Spring Boot 4. In that version the packages changed as well: `@WebMvcTest` is in `org.springframework.boot.webmvc.test.autoconfigure`, and needs `spring-boot-starter-webmvc-test`.

### The data layer: use the real database

```java
@TestConfiguration(proxyBeanMethods = false)
class Containers {
    @Bean
    @ServiceConnection
    PostgreSQLContainer postgres() {
        return new PostgreSQLContainer("postgres:18-alpine");
    }
}

@DataJpaTest
@Import(Containers.class)
class ProductRepositoryTest { ... }
```

`@ServiceConnection` reads the address, user and password of the container and configures the `DataSource`. No property is needed. Use the same version as production.

Why not H2? This repository uses a PostgreSQL command:

```sql
insert into product(sku, name) values (?, ?)
on conflict (sku) do update set name = excluded.name returning id
```

On PostgreSQL the test passed. On H2:

```
Syntax error in SQL statement "insert into product(sku, name) values (?, ?) [*]on conflict ..."
```

This is the good case, in which it fails. The bad one is when both accept the command and do different things: locking, isolation, string comparison, time zones.

### The false positive in @DataJpaTest

Each test runs in a transaction undone at the end. The data does not leak: two tests in the same class each found 0 rows. But JPA only sends an `update` to the database on `flush`, and a transaction that is undone may never reach it. Two products ended up with the same `sku`, which has a unique constraint:

| End of the test | Result |
|---|---|
| nothing | **passed** |
| `repository.flush()` | `DataIntegrityViolationException` |

When the test is about a constraint, call `flush()`. When it is about reading, also call `entityManager.clear()`, or the object comes from memory and not from the database.

### The context cache

Starting the context is the expensive part, so Spring keeps it between test classes. Three `@SpringBootTest` classes with the same configuration:

| Class | Time | Context |
|---|---|---|
| 1st | 1,298 ms | new |
| 2nd | 9 ms | the same |
| 3rd | 8 ms | the same |

Three others, each replacing a different bean with `@MockitoBean`:

| Class | Time | Context |
|---|---|---|
| 1st | 1,198 ms | new |
| 2nd | 1,113 ms | new |
| 3rd | 1,202 ms | new |

The cache key is the entire configuration: annotations, properties, profiles, mocks. Each variation is another application starting, and here also another database: the suite started 5 containers for 5 contexts. In a real application, with 15 seconds per context, 20 variations are 5 minutes.

What to do: a base class or a single annotation with the common configuration, and mocks only in slices.

```java
@SpringBootTest
@AutoConfigureMockMvc
@Import(Containers.class)
abstract class IntegrationTest {}
```

To see what is happening, turn on `logging.level.org.springframework.test.context.cache=DEBUG`. And avoid `@DirtiesContext`: it throws away the context, and the next class pays for a new one.

### A shared context is shared state

The other side of the cache: the three fast classes each inserted a product, and counted.

```
class 1: rows=1
class 2: rows=2
class 3: rows=3
```

`@SpringBootTest` does not undo anything by itself. A `assertThat(count).isEqualTo(1)` passes alone and fails in the suite, or passes until someone adds a class. It is the paper's third cause, and in it 74% of the fixes were to clean the shared state. Clean at the **start** of each test, which works even if the previous one was interrupted:

```java
@BeforeEach
void clean() { jdbc.sql("truncate table product restart identity cascade").update(); }
```

Putting `@Transactional` on the test also undoes the data, but only when the test and the code run on the same thread. With `webEnvironment = RANDOM_PORT`, the server uses another one, and its commits stay.

### Waiting without sleeping

For the first cause, the fix is not a longer `Thread.sleep`. It is to wait for the condition, with a limit:

```java
await().atMost(Duration.ofSeconds(5))
       .untilAsserted(() -> assertThat(orders.findById(id)).isPresent());
```

`Awaitility` comes with `spring-boot-starter-test`. It ends as soon as the condition is true, and fails with a clear message.

## Trade-offs

- **How many of each.** Many plain tests for rules, slices for what depends on the framework, and few whole ones for the main paths. If the rule is only testable with Spring, it is probably in the wrong place.
- **A mock says what you believe.** The controller test above passes even if the service never returns "Pen". At least one test has to go through all the layers.
- **Testcontainers needs Docker**, on the machine and in the CI. In exchange, the test environment is in the code and is the same for everyone.
- **Reusing the container between runs** (`withReuse(true)`) saves startup during development, and brings back the shared state. Do not use it in the CI:
  ```java
  new PostgreSQLContainer("postgres:18-alpine").withReuse(true)
  ```
- **Running a flaky test again hides it.** In the study, 24% of the fixes changed the application code, and nearly all of those fixed a real bug. Investigate before marking it as flaky.

## Documentation Links

- [An Empirical Analysis of Flaky Tests (Luo et al., FSE 2014)](https://doi.org/10.1145/2635868.2635920) - paper
- [Spring Boot Reference: Testing Spring Boot Applications](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html) - doc
- [Spring Boot Reference: Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html) - doc
- [Spring Framework Reference: Context Caching](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html) - doc
- [Testcontainers for Java: Postgres Module](https://java.testcontainers.org/modules/databases/postgres/) - doc
