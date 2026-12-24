---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A test needs data before it starts: a product, a stock, a customer. When this preparation grows, there are two temptations, to copy it or to hide it in `@BeforeEach`. This lesson shows a third way, which keeps the test readable, and how to test many values without copying the test.

## Use Cases

- Reduce tests with 20 lines of preparation.
- Test the limits of a rule: 29, 30 and 31 days.
- Make the message of a failure say what went wrong.

## Deep Dive

I ran everything with JUnit 6.1 and AssertJ 3.27.

### A method that creates the data

```java
class OrderTest {
  @Test
  void removesFromStock() {
    var stock = stockWith("PEN", 10);

    boolean accepted = new Order(stock).place("PEN", 4);

    assertThat(accepted).isTrue();
    assertThat(stock.quantityOf("PEN")).isEqualTo(6);
  }

  @Test
  void refusesMoreThanTheStock() {
    var stock = stockWith("PEN", 3);

    boolean accepted = new Order(stock).place("PEN", 4);

    assertThat(accepted).isFalse();
    assertThat(stock.quantityOf("PEN")).isEqualTo(3);
  }

  static Stock stockWith(String product, int quantity) {
    var stock = new Stock();
    stock.add(product, quantity);
    return stock;
  }
}
```

The number that matters, `10` or `3`, is in the test itself. Whoever reads it does not need to look for it elsewhere.

With the stock in a `@BeforeEach`, the same 10 units would serve all the tests. Changing it to correct one test would break others.

**Use `@BeforeEach` for what is not important for the result,** such as cleaning a table or creating a client.

For objects with many fields, the method should ask only for the ones that the test uses: `customer("Ana")`, and not the ten fields.

### Many values: `@CsvSource`

```java
@ParameterizedTest
@CsvSource({
    "2026-03-01, 2026-03-31, true",
    "2026-03-01, 2026-04-01, false",
    "2026-03-01, 2026-03-01, true",
})
void acceptsReturnsUpToThirtyDays(LocalDate purchase, LocalDate today, boolean accepted) {
  assertThat(Returns.accepts(purchase, today)).isEqualTo(accepted);
}
```

JUnit converts the text to `LocalDate`, `Duration`, `BigDecimal`, `enum` and others. I tested all of these.

Notice that `today` is a parameter. A test that uses `LocalDate.now()` depends on the day on which it runs, and one day it fails without any change in the code.

Three details of the CSV:

| Text | Value |
|---|---|
| `''` | empty text |
| nothing between the commas | `null` |
| `' a '` | keeps the spaces |

### Values that do not fit in text: `@MethodSource`

```java
static Stream<Arguments> orders() {
  return Stream.of(
      argumentSet("empty order", List.of(), 0),
      argumentSet("two products", List.of(200, 1500), 1700));
}

@ParameterizedTest
@MethodSource("orders")
void addsThePrices(List<Integer> prices, int total) {
  assertThat(Order.total(prices)).isEqualTo(total);
}
```

`argumentSet` gives a name to each case, and it appears in the report. It exists since JUnit 5.11.

For empty values, there is `@NullAndEmptySource`. For all the values of an `enum`, `@EnumSource`.

### The assertion decides the message

The same error, in several forms:

| Assertion | Message |
|---|---|
| `assertEquals(result, 30)`, with the order changed | `expected: <40> but was: <30>` (**wrong**) |
| `assertThat(result).isEqualTo(30)` | `expected: 30 but was: 40` |
| `assertThat(list.contains(3)).isTrue()` | `Expecting value to be true but was false` |
| `assertThat(list).contains(3)` | `Expecting [1, 2] to contain: [3]` |

And two traps of AssertJ:

- **`assertThat(result)` alone does not check anything,** and the test passes. I confirmed it.
- `as("total")` must come **before** `isEqualTo`. After it, the text does not appear.

For money, use `isEqualByComparingTo("2.5")`. With `isEqualTo`, `2.50` and `2.5` are different.

## Trade-offs

- **Do not put `if` inside a parameterized test.** If two groups of values need different checks, they are two tests.
- **Repetition in tests is not always bad.** Two similar and clear tests are better than one generic one that is difficult to read.
- **Avoid a base class with data for all the tests.** It becomes a place that nobody has the courage to change. Reserve it for infrastructure, such as the database.

## Lab

In this lab you get `Order` and `Inventory` **already built and working**. Your job is to test them by applying two ideas from the article: reuse fixtures through private factory methods instead of shared `@BeforeEach` fields, and collapse near-identical boundary tests into `@ParameterizedTest`s. The core idea is to feel why a mutable `Inventory` cannot be a field of the test class, and when `@CsvSource` is enough and when only `@MethodSource` works.

**The scenario**

An order consumes stock and carries two pure business rules.

- `Inventory`: stock per SKU, mutable on purpose (`addStock`, `quantityOf`, `remove`). `remove` returns `false` and leaves stock untouched when there are not enough units, never decrementing halfway.
- `Order.place(sku, quantity)`: returns the result of the inventory's `remove`.
- `Order.shippingFeeCents(total)`: free shipping (0) from 5000, 499 from 2000 up to below 5000, and 999 below that.
- `Order.isWithinReturnWindow(purchaseDate, today)`: returns allowed up to 30 days after the purchase, inclusive.
- `OrderTest`: has NO `@BeforeEach` and no shared `Inventory`/`Order` fields, on purpose. A shared field would let one test's `place()` change the starting stock for every other test.

**What you will do, step by step**

1. **Write the factory (TODO-00).** In `createInventoryWithStock(sku, quantity)`, create a new `Inventory`, call `addStock(sku, quantity)` once and return it. This is the Object Mother pattern: each test calls the factory and gets its own object.
2. **An order that succeeds (TODO-01).** With `createInventoryWithStock("SKU-1", 10)`, build `new Order(inventory)`, call `place("SKU-1", 5)`, check `true` and that `inventory.quantityOf("SKU-1")` is now 5.
3. **An order that fails (TODO-02).** With only 3 units, `place("SKU-1", 5)` returns `false` and the stock is still 3: a rejected order must not decrement partially. This is a brand new `Inventory`, unaffected by the previous test.
4. **Shipping fee tiers (TODO-03).** Add a `@CsvSource` with `orderTotalCents, expectedFeeCents` rows that pin down the tiers, covering the value just below and the exact value of each boundary (1999 and 2000, 4999 and 5000).
5. **Return window (TODO-04 and TODO-05).** Add `@MethodSource("returnWindowCases")` to the test and implement `returnWindowCases()` returning a `Stream<Arguments>` of `(purchaseDate, today, expected)` triples built from `LocalDate.now()`: 30 days after the purchase (inside, `true`), 31 days after (outside, `false`) and on the purchase date itself (`true`). Since arithmetic on `LocalDate.now()` is not a compile-time constant, `@CsvSource` or `@ValueSource` will not do here.

**How you know you are done**

`mvn test` is all green. You can explain what would go wrong if `Inventory` were a shared field and why the return window test needs `@MethodSource`.

**Optional challenges**

- **TODO-06:** rewrite the asserts of `placeSucceedsWhenEnoughInventory` with AssertJ's fluent `assertThat(...).isEqualTo(...)` and `isTrue()` instead of `assertEquals`/`assertTrue`, and compare how the "subject, action, object" phrasing reads against the positional expected/actual arguments.

**Prerequisites:** JUnit 5 fundamentals (`@Test`, `@ParameterizedTest`, `assertEquals`) and reading `Order` and `Inventory` in `src/main/java`.

**How to run it:** clone the repository, go into `testing-concepts/reusing-test-fixtures-and-parameterized-tests` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/reusing-test-fixtures-and-parameterized-tests test`). The factory and `returnWindowCases()` throw `UnsupportedOperationException` and the other tests start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020) — Chapter 3 "The anatomy of a unit test", Sections 3.3, 3.5-3.6, pp. 50-63 — book
- [JUnit 5 User Guide — Parameterized Tests](https://junit.org/junit5/docs/current/user-guide/#writing-tests-parameterized-tests) — doc
- [AssertJ — Fluent assertions for Java](https://assertj.github.io/doc/) — doc
