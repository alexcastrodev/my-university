---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Whoever reads a test wants to know three things: what was the situation, what happened and what was expected. This lesson shows how to organize a test in these three parts and how to give it a name that explains the failure without opening the file.

## Use Cases

- Write tests that the whole team reads quickly.
- Understand a failure in the CI only by its name.
- Notice that a test, or the class itself, does too many things.

## Deep Dive

### Three parts, separated by a blank line

```java
@Test
void refusesADeliveryInThePast() {
  var today = LocalDate.of(2026, 12, 24);
  var delivery = new Delivery(today.minusDays(1));

  boolean accepted = delivery.isAcceptedOn(today);

  assertFalse(accepted);
}
```

1. **Prepare** the situation.
2. **Act,** with one call.
3. **Verify** the result.

In English, it is known as *Arrange, Act, Assert*, or *Given, When, Then*. You do not need to write these words as comments if the blank lines are there.

### What each part reveals

| You notice | It probably means |
|---|---|
| the preparation is long | the class depends on too many things, or a creation method is missing (`reusing-test-fixtures-and-parameterized-tests`) |
| the action has two lines | the class forces whoever uses it to remember the second call |
| act, verify, act, verify | there are two tests here |
| `if` or `for` | there are two tests, or a parameterized one |

The second line deserves attention:

```java
boolean sold = customer.buy(stock, "pen", 5);
stock.remove("pen", 5);
```

If someone forgets the second line, the stock becomes wrong. The test did not create the problem: it showed it. The correction is in the class, with a method that does both things.

### Several `assert` are not a problem

A test must verify **one behavior**, and it can need several checks: the purchase was accepted, the stock fell and the total is correct. Use `assertAll` to see all the failures together.

### Names that explain

Compare in a list of failures:

| Name | What it says |
|---|---|
| `testDelivery2` | nothing |
| `isAcceptedOn_pastDate_returnsFalse` | the method, which can change its name |
| `refusesADeliveryInThePast` | the rule that broke |

Three suggestions:

- Describe the rule, as you would explain it to someone who does not program.
- Do not put the name of the method. It changes, and the name of the test becomes old.
- Avoid "should" and "correctly". `calculatesCorrectly` does not say what is correct.

If you prefer words separated by `_`, JUnit changes them for spaces in the report:

```java
@DisplayNameGeneration(DisplayNameGenerator.ReplaceUnderscores.class)
class DeliveryTest {
  @Test
  void refuses_a_delivery_in_the_past() { }
}
```

With this, my report showed `refuses a delivery in the past`.

## Trade-offs

- **Integration tests can have more than one step.** Creating, changing and deleting in the same test saves time when each preparation is slow. In fast tests, separate them.
- **Consistency is worth more than the ideal style.** In an existing project, follow the style already used and improve it little by little.
- **Do not force the three parts in one line tests.** `assertEquals(3, sum(1, 2))` is already clear.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020) — Chapter 3 "The anatomy of a unit test", Sections 3.1, 3.4, pp. 41-48, 54-58 — book
- [JUnit 5 User Guide — Writing Tests](https://junit.org/junit5/docs/current/user-guide/#writing-tests) — doc
- [AssertJ — Fluent assertions for Java](https://assertj.github.io/doc/) — doc
