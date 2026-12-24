---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Having many tests does not mean being protected. This lesson shows what the coverage number really measures, a common configuration that **turns off its verification without warning**, and how to write code that is easy to test.

## Use Cases

- Find important code that no test executes.
- Discover why the CI accepts a low coverage.
- Decide what to change in a class that is difficult to test.

## Deep Dive

I ran the examples with JaCoCo 0.8.16, JUnit 6.1 and Java 25.

### What coverage measures

Coverage says which lines **were executed** during the tests. It does not say if someone checked the result. This test covers 100% of the branches of `priceFor`, and does not verify anything:

```java
@Test
void withoutAssert() {
  Shipping.priceFor(6000);
  Shipping.priceFor(3000);
  Shipping.priceFor(1);
}
```

If the method returned any other number, the test would continue to pass. Therefore:

- **Low coverage is useful information:** that code has no test.
- **High coverage does not prove anything.** To measure the quality of the checks, use mutation tests (see `mutation-testing-with-pit`).

### Generate the report

```xml
<plugin>
  <groupId>org.jacoco</groupId>
  <artifactId>jacoco-maven-plugin</artifactId>
  <version>0.8.16</version>
  <executions>
    <execution>
      <goals><goal>prepare-agent</goal></goals>
    </execution>
    <execution>
      <id>report</id>
      <phase>test</phase>
      <goals><goal>report</goal></goals>
    </execution>
  </executions>
</plugin>
```

After `mvn test`, open `target/site/jacoco/index.html`. Look first at the classes with money, permissions and dates.

Prefer the **branch** number to the line one. In `return total >= 2000 ? 499 : 999;`, one test already covers the line, but only one of the two paths.

### The verification that does not run

Many projects require a minimum, with the goal `check`. I created a project with 33% of the branches covered and a minimum of 80%:

| Configuration of Surefire | Result |
|---|---|
| none | `Coverage checks have not been met`, and the build fails |
| `<argLine>-Xmx512m</argLine>` | **`BUILD SUCCESS`** |

JaCoCo enters through the `argLine` property. Whoever defines another `argLine` erases it, there is no data, and JaCoCo only says:

```text
Skipping JaCoCo execution due to missing execution data file
```

The correction is to keep the previous value:

```xml
<argLine>@{argLine} -Xmx512m</argLine>
```

Check today: look for `Skipping JaCoCo` in the log of your CI.

### Code that is easy to test

A class is difficult to test when it looks for what it needs by itself:

```java
class Coupon {
  boolean isValid(String code) {
    var row = new JdbcTemplate(Database.current()).queryForMap("select ...", code);
    return LocalDate.now().isBefore((LocalDate) row.get("expires"));
  }
}
```

To test this rule, you need a database and the correct day. Separate the rule and receive the values:

```java
record Coupon(String code, LocalDate expires) {
  boolean isValidOn(LocalDate day) {
    return day.isBefore(expires);
  }
}
```

Now the test has one line. The query goes to another class, tested with a real database.

| Signal in the class | What to do |
|---|---|
| `LocalDate.now()`, `Random`, `UUID` in the middle of the rule | receive the value, or a `Clock` |
| `new` of something that uses network or database | receive it in the constructor |
| receives a large object and uses one field | receive only the field |
| the test needs five mocks | the class does too many things |

## Trade-offs

- **A coverage goal changes behavior.** With a rigid 90%, tests without checks appear. Prefer not to let the number of new code fall.
- **Do not test what has no rule.** Getters, records and configuration need no test of their own.
- **Do not change the design only for the test.** Making a private method public is a sign that the rule belongs in another class.

## Documentation Links

- [JaCoCo — official site](https://www.jacoco.org) — doc
- [PIT (Pitest) — mutation testing for Java](https://pitest.org) — doc
- [JUnit in Action, 3rd Ed. — Ch. 6, "Test quality," pp. 101–121 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
