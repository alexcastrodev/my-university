---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The test pyramid is a simple idea: have **many** fast tests, **some** integration tests and **few** that use the whole system. This lesson shows the reason with measured times, how to separate the groups in Maven and a configuration error that makes a broken test **pass**.

## Use Cases

- Reduce a CI that takes 40 minutes.
- Decide at which level to test a rule.
- Run only the fast tests before each commit.

## Deep Dive

### The three levels

```mermaid
flowchart TD
    E["few: the whole system, through the screen or the API"] --> I["some: with a real database or a container"]
    I --> U["many: only code, in memory"]
```

### Why this proportion

Times that I measured in the lessons of this track:

| Test | Time |
|---|---|
| 1,000 checks of a rule, in memory | 1.2 ms |
| 5 tests of processing and reading a file | 30 ms |
| 5 tests with Spring and PostgreSQL in a container | 5.5 s |

A test with a database costs about a second. A test of a rule is almost free. If you have 50 combinations of discount, test them in memory, and use the database for **one** complete purchase.

### Choose the level by the question

| Question | Level |
|---|---|
| is the discount for 3 products correct? | in memory |
| does the query return only the active customers? | real database |
| does the API refuse a request without login? | the API, without a screen |
| can a customer buy from start to finish? | the whole system, one or two tests |

**Test at the lowest level that can find the error.** And do not repeat the same check in all of them.

### Separate the groups in Maven

By convention, `*Test` runs with Surefire, and `*IT` with Failsafe:

```xml
<plugin>
  <artifactId>maven-failsafe-plugin</artifactId>
  <version>3.6.1</version>
  <executions>
    <execution>
      <goals>
        <goal>integration-test</goal>
        <goal>verify</goal>
      </goals>
    </execution>
  </executions>
</plugin>
```

- `mvn test`: only the fast ones.
- `mvn verify`: all of them.

### The error that hides a broken test

I created a `DatabaseIT` that always fails:

| Configuration | Result of the build |
|---|---|
| Failsafe with the two goals, `mvn verify` | **fails**, correct |
| Failsafe without the `verify` goal | `BUILD SUCCESS` |
| the two goals, but with the command `mvn integration-test` | `BUILD SUCCESS` |
| without Failsafe | `BUILD SUCCESS`, and the test did not even run |

`integration-test` only runs and records. Whoever makes the build fail is `verify`. Check your `pom.xml` and the command of the CI.

### If your pyramid is upside down

Many tests through the screen and few of the rules: slow, and they fail for reasons that are not errors. Do not delete everything at once:

1. Choose the slowest or the most unstable test.
2. Write the same check at a lower level.
3. Delete the old one.

## Trade-offs

- **The shape is a guide, not a law.** A system that only saves and reads data has few rules, and more tests with a database make sense.
- **Tests with a container became cheap.** Today, using the real database is better than simulating it.
- **Many small tests do not prove that the system starts.** Have at least one that uses everything.

## Documentation Links

- [The Practical Test Pyramid — Martin Fowler / Ham Vocke](https://martinfowler.com/articles/practical-test-pyramid.html) — doc
- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) — doc
- [JUnit in Action, 3rd Ed. — Ch. 22, "Implementing a test pyramid strategy with JUnit 5," pp. 471–491 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
