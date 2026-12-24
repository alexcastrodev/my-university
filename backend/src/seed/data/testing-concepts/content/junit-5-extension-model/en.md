---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

An extension adds behavior to JUnit tests: it creates an object, starts a server or decides if a test runs. `@SpringBootTest`, Mockito and Testcontainers work in this way. This lesson shows what is already ready, how to write a useful extension with few lines, and in which order several of them run.

## Use Cases

- Start a slow server once and use it in many classes.
- Run a test only when there is an API key.
- Understand what `@ExtendWith(MockitoExtension.class)` does.

## Deep Dive

I ran everything with JUnit 6.1.

### First see if it already exists

```java
@Test
@EnabledIfEnvironmentVariable(named = "API_KEY", matches = ".+")
void callsTheRealApi() { }

@Test
@EnabledOnOs(OS.LINUX)
void usesLinuxSockets() { }

@Test
void savesTheReport(@TempDir Path directory) { }
```

`@TempDir` creates a folder and deletes it at the end. There are also conditions for the Java version, the system property and a method of yours, with `@EnabledIf`.

### An extension that shares a server

```java
class FakeServerExtension implements ParameterResolver {
  private static final Namespace NAMESPACE = Namespace.create(FakeServerExtension.class);

  @Override
  public boolean supportsParameter(ParameterContext parameter, ExtensionContext context) {
    return parameter.getParameter().getType() == FakeServer.class;
  }

  @Override
  public Object resolveParameter(ParameterContext parameter, ExtensionContext context) {
    return context.getRoot().getStore(NAMESPACE)
        .computeIfAbsent(FakeServer.class, key -> new FakeServer(), FakeServer.class);
  }
}
```

```java
@ExtendWith(FakeServerExtension.class)
class PaymentTest {
  @Test
  void pays(FakeServer server) {
    assertTrue(server.isRunning());
  }
}
```

- `ParameterResolver` delivers a value to the parameter of a test.
- The **store** keeps objects between tests. In `getRoot()`, the object is valid for the entire execution.
- If the object implements `AutoCloseable`, JUnit closes it at the end. You do not need `@AfterAll`.

I used it in two classes, with three tests. The server opened **once** and closed **once**, at the end of everything.

In JUnit 5, the method is called `getOrComputeIfAbsent`.

### The moments in which an extension can act

| Interface | When |
|---|---|
| `ExecutionCondition` | decides if the test runs |
| `BeforeAllCallback`, `AfterAllCallback` | once per class |
| `BeforeEachCallback`, `AfterEachCallback` | in each test |
| `ParameterResolver` | delivers a parameter |
| `TestExecutionExceptionHandler` | when the test throws an error |
| `TestWatcher` | receives the final result |

### The order is the one you write

I declared two extensions and recorded the calls:

| Declaration | Order |
|---|---|
| `@ExtendWith({First.class, Second.class})` | First before, Second before, **test**, Second after, First after |

Whoever enters first leaves last, as in blocks of `try`. The `@BeforeEach` of the class runs after all the `before` of the extensions. For this reason, a mock already exists when your `@BeforeEach` starts.

### With configuration: `@RegisterExtension`

When the extension needs a value, create it in a field:

```java
@RegisterExtension
static final FakeServerExtension server = new FakeServerExtension(8089);
```

WireMock uses this form.

## Trade-offs

- **For one class only, `@BeforeEach` is simpler.** Write an extension when the third class needs the same thing.
- **A shared object can carry data from one test to another.** Clean its state in a `BeforeEachCallback`.
- **Too many extensions hide what the test does.** Whoever reads the test must understand where each value comes from.
- **A condition can hide a test forever.** In my test, `-Djunit.jupiter.conditions.deactivate=*` made all of them run, including the ones with `@Disabled`. Use it from time to time to see what is turned off.

## Documentation Links

- [JUnit 5 User Guide — Extension Model](https://docs.junit.org/current/user-guide/#extensions) — doc
- [JUnit 5 Jupiter API — `Extension`](https://junit.org/junit5/docs/current/api/org.junit.jupiter.api/org/junit/jupiter/api/extension/Extension.html) — doc
- [JUnit in Action, 3rd Ed. — Ch. 14, "JUnit 5 extension model," pp. 263–280 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
