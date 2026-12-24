---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

JUnit is the library that runs tests in Java. This lesson shows the few annotations that you use every day and three ways in which a test **does not run and nobody warns you**.

The code is the same in JUnit 5 and in JUnit 6, which is the current version and requires Java 17.

## Use Cases

- Test a rule with several values, including the limits.
- Verify that an invalid value is refused.
- Discover why a test that you wrote does not appear in the result.

## Deep Dive

I ran everything with JUnit 6.1 and Maven.

### The daily base

```java
class CartTest {
  Cart cart;

  @BeforeEach
  void createCart() {
    cart = new Cart();
  }

  @Test
  void startsEmpty() {
    assertEquals(0, cart.total());
  }

  @Test
  void addsPrices() {
    cart.add("pen", 200);
    cart.add("cup", 1500);
    assertEquals(1700, cart.total());
  }

  @Test
  void refusesNegativePrice() {
    var error = assertThrows(IllegalArgumentException.class, () -> cart.add("pen", -1));
    assertEquals("negative price: pen", error.getMessage());
  }
}
```

- `@Test` marks a test. The class and the method do not need to be `public`.
- `@BeforeEach` runs before **each** test.
- `assertThrows` verifies the error and returns it, so that you can check the message.

### Each test receives a new object

JUnit creates another instance of the class for each method. I put a counter in a field, and it was worth 1 in the two tests. For this reason, one test does not disturb the other, as long as you do not use `static` fields.

`@BeforeAll` runs only once, and must be `static`, because there is no instance yet. If you forget, the damage is large. In my test, **no test of the project ran**:

```text
@BeforeAll method 'void CartTest.createDatabase()' must be static
Tests run: 0
```

### Several values: `@ParameterizedTest`

```java
@ParameterizedTest(name = "{0} cents: shipping {1}")
@CsvSource({
    "4999, 1000",
    "5000, 0",
})
void shippingIsFreeFromFiftyOnwards(int total, int shipping) {
  assertEquals(shipping, Shipping.priceFor(total));
}
```

Test the two sides of each limit. When one fails, the message shows which line it was. With an empty list of values, the test **fails**, which is good.

To repeat an entire class with several values, there is `@ParameterizedClass`.

### Group with `@Nested`

```java
@Nested
class WithOneProduct {
  @BeforeEach
  void addPen() {
    cart.add("pen", 200);
  }

  @Test
  void removesTheProduct() {
    cart.remove("pen");
    assertEquals(0, cart.total());
  }
}
```

The `@BeforeEach` of the outer class runs first, and then the inner one.

### Several checks: `assertAll`

A normal `assertEquals` stops at the first error. `assertAll` shows all of them:

```text
cart (2 failures)
  expected: <1> but was: <2>
  expected: <a> but was: <b>
```

### Tests that do not run, in silence

I created each case, and Maven finished without any warning:

| Case | Solution |
|---|---|
| the class is called `CartTests2` or `CartSpec` | the name must start with `Test`, or end with `Test`, `Tests` or `TestCase` |
| an inner `static` class without `@Nested` | add `@Nested` and remove `static` |
| `import org.junit.Test`, from JUnit 4, with Surefire 3.5 or older | use `org.junit.jupiter.api.Test` |

A `private` method, or one that returns a value, also does not run, but in this case JUnit 6 writes a warning.

**The simplest protection:** make each new test fail once before you trust it.

### Skip a test

`@Disabled("reason")` turns it off. `assumeTrue(condition)` stops the test and marks it as skipped, without failure. Be careful: a skipped test appears in green. If the condition is always false in the CI, the test never runs.

## Trade-offs

- **`@RepeatedTest(100)` does not correct an unstable test.** It helps to reproduce it (see `flaky-tests-causes-and-fixes`).
- **`@TestFactory` creates tests while running, but `@BeforeEach` runs only once for all of them.** I confirmed it with 2 dynamic tests and 1 call. Prefer `@ParameterizedTest`.
- **`assertThrows` accepts subclasses.** `assertThrows(RuntimeException.class, ...)` passes with almost any error. Use the specific class.
- **For lists and objects, AssertJ gives better messages.** It works together with JUnit.

## Lab

In this lab you get the `LoyaltyAccount` class **already built and working**, and a test class `LoyaltyAccountTest` full of methods that fail on purpose. There is no production code to write: your job is to write the JUnit 5 tests that prove the account behaves correctly. The core idea is to feel the JUnit 5 lifecycle and core API in practice: a fresh object per test, asserts that do not hide failures, a table of cases that pins down the boundaries and a `@Nested` group with its own setup.

**The scenario**

A loyalty account earns and redeems points and exposes a tier derived from the balance.

- `LoyaltyAccount`: the `LoyaltyAccount(memberId, startingPoints)` constructor rejects a blank id and negative points.
- `earn(amount)` and `redeem(amount)`: both reject a non-positive amount with `IllegalArgumentException`, and `redeem` throws `IllegalStateException` when the balance is too low.
- `tier()`: BRONZE below 500, SILVER from 500 to 999, GOLD from 1000 up.
- `LoyaltyAccountTest`: every method already carries a TODO comment saying exactly what to check.

Read the rules of `earn`, `redeem` and `tier` before testing: they are new methods with their own rules, and copying the article is not enough.

**What you will do, step by step**

1. **Give every test a new account (TODO-00).** In `@BeforeEach`, assign `new LoyaltyAccount("M-1", 100)` to `account`. It must run before EACH test, not once, because the account is mutable and a shared instance would let one test's `earn`/`redeem` leak into the next test's balance.
2. **Test earning points (TODO-01).** Call `earn(150)` and check that `getPoints()` is now 250.
3. **Test rejection of invalid amounts (TODO-02).** `earn(0)` and `earn(-5)` must throw `IllegalArgumentException`. Check both in a single `assertAll()` with `assertThrows`, so a failure in one does not hide a failure in the other.
4. **Pin down the tier boundaries (TODO-03).** Add a `@CsvSource` with "points, expected tier" rows covering the value just below and the exact value of each boundary (499 and 500, 999 and 1000). Get an edge wrong and the test lets a bug through.
5. **Group redeeming in a `@Nested` class (TODO-04).** Inside `WhenRedeemingPoints`, write a `@BeforeEach` that calls `account.earn(200)` (the account ends up with 300, since the outer `@BeforeEach` already gave it 100) and three tests: `redeem(100)` leaves 200 points, `redeem(1000)` throws `IllegalStateException` and `redeem(0)` throws `IllegalArgumentException`.

**How you know you are done**

`mvn test` is all green. You can explain why the outer `@BeforeEach` also runs for the `@Nested` tests, and why testing only the middle of each tier range would let a `>` slip in where `>=` belongs.

**Optional challenges**

- **TODO-05:** write a `@TestFactory` method that returns `Stream<DynamicTest>` and generates the `tier()` checks at runtime instead of separate `@Test` methods.

**Prerequisites:** basic Java syntax, and reading `LoyaltyAccount` in `src/main/java` before writing any test.

**How to run it:** clone the repository, go into `testing-concepts/junit-5-fundamentals` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/junit-5-fundamentals test`). The methods start with `fail("TODO-NN: not implemented yet")`, so the list of red tests is your checklist.

## Documentation Links

- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) — doc
- [JUnit 5 Jupiter API — Assertions](https://junit.org/junit5/docs/current/api/org.junit.jupiter.api/org/junit/jupiter/api/Assertions.html) — doc
- [JUnit in Action, 3rd Ed. — Ch. 2, "Exploring core JUnit," pp. 15–46 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
