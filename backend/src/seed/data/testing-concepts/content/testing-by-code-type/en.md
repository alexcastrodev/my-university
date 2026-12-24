---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You do not have time to test everything in the same way. This lesson divides the code into four types and says how to test each one. With this, the effort goes to where an error costs more.

## Use Cases

- Start the tests of a project that has none.
- Decide if a class needs a unit test, an integration test or none.
- Explain why a class is so difficult to test.

## Deep Dive

### Two questions about each class

1. Does it have important **rules**: conditions, calculations, money?
2. Does it talk to **many others**: database, network, several services?

| | Talks to few | Talks to many |
|---|---|---|
| **Has rules** | rules: **many unit tests** | mixed: **divide it first** |
| **Has no rules** | simple code: no test of its own | coordination: **few integration tests** |

### What each one looks like

- **Rules.** `ShippingCalculator`, `PasswordPolicy`. They are the best investment: easy to test, and an error costs a lot.
- **Coordination.** A controller or a service that searches, calls the rule and saves. A test with a real database proves that the parts are connected. A test with everything mocked only repeats the code.
- **Simple code.** Getters, records, configuration. It is executed by the other tests.
- **Mixed.** An `OrderService` with 600 lines that calculates discounts and sends e-mails. It is where the errors live, and where it is most difficult to test.

### What to do with the mixed code

Do not write a test with ten mocks. Take the rule out:

```java
// before: everything in OrderService.finish()
var order = orders.find(id);
int discount = /* 40 lines of conditions */ 0;
orders.save(order.withDiscount(discount));

// after
var order = orders.find(id);
orders.save(order.withDiscount(Discounts.of(order, today)));
```

`Discounts` becomes a class of rules, with many quick tests. The service becomes coordination, with one or two (see `functional-architecture-and-testability`).

### Where to start in an old project

Git knows which files change the most:

```bash
git log --since='6 months ago' --format= --name-only -- '*.java' \
  | sort | uniq -c | sort -rn | head -20
```

Whoever changes a lot **and** has many rules comes first. An ugly class that nobody has touched for three years can wait.

Before dividing one of these classes, write one or two tests of what it does today, even if they are slow. They protect you during the change.

## Trade-offs

- **The same coverage goal for everything is a waste.** Require a lot from the rules, and little from the rest.
- **The division is not exact.** If you are in doubt, ask how much an error there would cost.
- **Simple code can become a rule.** When the first `if` appears, it is time for the first test.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020) — Chapter 7 "Refactoring Toward Valuable Unit Tests", "Identifying the Code to Refactor", pp. 152-155 — book
- Gerard Meszaros, *xUnit Test Patterns: Refactoring Test Code* (Addison-Wesley, 2007) — origin of the Humble Object pattern — book
