---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

JUnit is divided into parts: one finds and starts the tests, and others know how to run each type. This explains how old tests, of JUnit 4, and new ones live in the same project, and why some old tests **stop running without an error** during a migration. This lesson shows how to migrate without losing any.

## Use Cases

- Migrate a project from JUnit 4 little by little.
- Discover why the number of tests fell after an update.
- Move from JUnit 5 to JUnit 6.

## Deep Dive

I tested it with JUnit 6.1 and Maven Surefire 3.2, 3.5, 3.6 and 3.7.

### The three parts

```mermaid
flowchart LR
    M["Maven, Gradle, IDE"] --> P["JUnit Platform: finds and starts"]
    P --> J["Jupiter: new tests"]
    P --> V["Vintage: JUnit 3 and 4 tests"]
    P --> O["others: Cucumber, jqwik"]
```

The Platform does not know what `@Test` is. It asks each **engine** which tests it recognizes. Two consequences:

- Different types of test run together, in a single report.
- **If no engine recognizes a test, it does not run, and this is not an error.**

### The migration in four steps

**1. Write down how many tests run today.** It is the most important number of the migration:

```bash
mvn test | grep "Tests run" | tail -1
```

**2. Add the two engines.** `junit-jupiter` for the new ones and Vintage for the old ones:

```xml
<dependency>
  <groupId>org.junit.vintage</groupId>
  <artifactId>junit-vintage-engine</artifactId>
  <scope>test</scope>
</dependency>
```

**3. Convert one class at a time,** and compare the number.

**4. Remove Vintage and the `junit:junit` dependency.** Without them, a forgotten `import org.junit.Test` becomes a compilation error, and not a test that disappears.

### How tests disappear

I put a JUnit 4 test in a project with Jupiter and **without** Vintage:

| Surefire | Did the old test run? | Result of the build |
|---|---|---|
| 3.2.5 | **no** | `BUILD SUCCESS` |
| 3.5.4 | **no** | `BUILD SUCCESS` |
| 3.6.1 and 3.7.0 | yes | `BUILD SUCCESS` |

Another case: a JUnit 4 class that is not `public` did not run, even with Vintage. In Jupiter, `public` is not necessary.

### What changes in the code

| JUnit 4 | Jupiter |
|---|---|
| `org.junit.Test` | `org.junit.jupiter.api.Test` |
| `@Before`, `@After` | `@BeforeEach`, `@AfterEach` |
| `@BeforeClass`, `@AfterClass` | `@BeforeAll`, `@AfterAll` |
| `@Ignore` | `@Disabled` |
| `@Test(expected = X.class)` | `assertThrows(X.class, ...)` |
| `@RunWith(...)` | `@ExtendWith(...)` |
| `TemporaryFolder` | `@TempDir` |
| `@Category` | `@Tag` |
| `assertEquals("message", a, b)` | `assertEquals(a, b, "message")` |

Careful with the last line: the message changed position. With three texts, the old code **compiles** and compares the wrong values.

OpenRewrite does most of this automatically, with the recipe `org.openrewrite.java.testing.junit5.JUnit4to5Migration`. Compare the number of tests in the same way.

### From JUnit 5 to 6

- It requires Java 17.
- All the parts now have the same version number.
- Vintage is deprecated: use it only during the migration.

With Spring Boot 4, you do not choose the version: it already brings JUnit 6.

## Trade-offs

- **Do not mix the two in one class.** A `@Before` of JUnit 4 in a Jupiter test is ignored, and the field stays `null`.
- **You do not need to migrate everything now.** Vintage works. Migrate a class when you need to change it, and set a date to finish.
- **Use the BOM.** `junit-bom` keeps the parts in the same version. Different versions give errors that are difficult to understand.

## Documentation Links

- [JUnit 5 User Guide — Architecture](https://docs.junit.org/current/user-guide/#overview-what-is-junit-5) — doc
- [JUnit 5 User Guide — Migrating from JUnit 4](https://docs.junit.org/current/user-guide/#migrating-from-junit4) — doc
- [JUnit in Action, 3rd Ed. — Ch. 3, "JUnit architecture," pp. 47–62 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
- [JUnit in Action, 3rd Ed. — Ch. 4, "Migrating from JUnit 4 to JUnit 5," pp. 63–86 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
