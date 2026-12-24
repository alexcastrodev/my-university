---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Some tests find errors. Others only break when you reorganize the code, without any real error. This lesson compares four ways of testing the same class and gives four questions to decide if a test is worth keeping. The four questions come from the book *Unit Testing*, by Vladimir Khorikov.

## Use Cases

- Decide if an old test should be corrected or deleted.
- Understand why each refactoring breaks dozens of tests.
- Explain in a review why a test with many mocks protects little.

## Deep Dive

### The four questions

| Question | A bad sign |
|---|---|
| Does it find errors? (*protection against regressions*) | it tests a getter |
| Does it survive a refactoring? (*resistance to refactoring*) | it breaks when you rename or divide a method |
| Is it fast? (*fast feedback*) | nobody runs it before the commit |
| Is it easy to read? (*maintainability*) | 40 lines of preparation |

The second is the most forgotten. When tests fail without an error, the team learns to ignore them, and one day ignores a real one.

### The experiment

A class adds prices, gives a 10% discount from 10,000 on and asks another class for the taxes. I tested it by the result:

```java
@Test
void appliesDiscountAndTaxes() {
  var checkout = new Checkout(new RealTaxes());

  int total = checkout.total(List.of(new Item("desk", 6000), new Item("chair", 4000)));

  assertEquals(10800, total);
}
```

And with a mock:

```java
@Test
void asksForTheTaxes() {
  Taxes taxes = mock(Taxes.class);
  when(taxes.on(9000)).thenReturn(1800);

  int total = new Checkout(taxes).total(List.of(new Item("desk", 6000), new Item("chair", 4000)));

  assertEquals(10800, total);
  verify(taxes).on(9000);
}
```

I also tested the private method by reflection, and a getter. Then I changed the class in three ways and ran everything with JUnit 6.1:

| Change | By the result | With mock | Private method | Getter |
|---|---|---|---|---|
| refactoring, **without any error** | passes | **fails** | **fails** | passes |
| error in the discount limit | **fails** | **fails** | **fails** | passes |
| error in the taxes class | **fails** | passes | passes | passes |

The correct behavior is: pass in the first line and fail in the other two. **Only the first test does this.**

- The mock failed in the refactoring because the class started to calculate the tax of each item. The total was the same.
- The mock did not see the error in the taxes, because the real class was not there.
- The getter never fails. It does not protect anything.

### It was also fast

A thousand executions of the test by the result took 1.2 millisecond. Using the real class was not slower: the class does not access a network or a database.

### And the tests that use a database or the network?

They find more errors and are slower. You cannot have the maximum of the four in one test. A good division:

- **Many fast tests** for the rules.
- **Some with a real database,** for the queries and the main paths (see `test-pyramid-strategy`).

The one thing you should not give up is surviving a refactoring.

## Trade-offs

- **Delete without guilt a test that never fails for a good reason.** It costs reading and maintenance.
- **A test that fails with a refactoring should be rewritten,** and not only adjusted to pass.
- **Mocks continue to be correct at the edges,** such as sending an e-mail or charging a card (see `observable-behavior-and-mock-fragility`).

## Lab

In this lab you get the `Invoice` class **already built and working** and a test class with methods that fail on purpose. There is no production code to write: your job is to write tests that each target one of the article's four pillars (protection against regressions, resistance to refactoring, fast feedback and maintainability). The core idea is to feel that every test asked for here could "just pass" if written carelessly, and that what matters is HOW you assert, not only WHAT you assert.

**The scenario**

An invoice sums line items and applies a bulk discount.

- `LineItem`: a record with `name`, `quantity` and `unitPrice`. `lineTotal()` is price times quantity.
- `Invoice`: `total()` sums the items, applies a 10% discount once the subtotal reaches 100.00 (inclusive) and rounds to 2 places. `itemCount()` just delegates to `items.size()`.
- The summing of the items happens in a **private** `computeSubtotal()` method, on purpose: your test has to go through `total()`.
- `InvoiceTest`: each method carries a TODO naming the pillar it must demonstrate.

**What you will do, step by step**

1. **Protect against regressions (TODO-00).** Build an `Invoice` with a single `LineItem("Widget", 3, new BigDecimal("40.00"))`, a subtotal of 120.00, above the threshold. Check that `total()` equals a HARDCODED `BigDecimal("108.00")` that you computed by hand. If you re-derived the expected value with `Invoice`'s own formula, the test would copy the bug along and catch nothing.
2. **The boundary just below the threshold (TODO-01).** A single item of exactly 99.99, just under 100.00. `total()` must be `BigDecimal("99.99")`, with no discount.
3. **Resist refactoring (TODO-02).** Use THREE items that sum to EXACTLY 100.00 (for example 50.00 + 30.00 + 20.00, quantity 1 each) and check that `total()` is `BigDecimal("90.00")`. Assert ONLY through `total()`: do not reference `computeSubtotal()` and do not add a getter for the subtotal. That way the test keeps passing if the private method is renamed, inlined or rewritten.
4. **Keep it cheap (TODO-03).** An `Invoice` built from `List.of()` and `total()` equal to `BigDecimal("0.00")`, with no setup beyond the empty list. This is the kind of test that stays easy to read and to maintain as the class grows.

**How you know you are done**

`mvn test` is all green. You can explain which pillar each test earns and which one it gives up, and why the test in step 3 would survive a rewrite of `computeSubtotal()` while a test that depended on it would break.

**Optional challenges**

- **TODO-04:** write a test for `itemCount()` with any three items and compare how little it protects against regressions next to TODO-00, even though it is just as fast and just as resistant to refactoring.

**Prerequisites:** JUnit 5 fundamentals (`@Test`, `assertEquals`) and reading `Invoice` and `LineItem` in `src/main/java`, noting that the summing happens in a private method.

**How to run it:** clone the repository, go into `testing-concepts/four-pillars-of-a-good-unit-test` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/four-pillars-of-a-good-unit-test test`). The test methods start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020) — Chapter 4 "The Four Pillars of a Good Unit Test", pp. 67-86 — book
- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) — doc
