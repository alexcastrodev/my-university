---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Some habits make tests that lie: they pass with an error, or fail without one. This lesson shows six of them, with what to do in the place of each one.

## Use Cases

- Review a pull request with tests.
- Discover why a test passed and the error reached production.
- Make a test stop depending on the day and the hour.

## Deep Dive

I ran the examples with JUnit 6.1.

### 1. Copy the formula to the test

```java
int sum = 10000;
int net = sum > 10000 ? sum * 90 / 100 : sum;
assertEquals(net + net * 20 / 100, checkout.total(items));
```

The discount should start **at** 10,000, but the code has `>` in the place of `>=`. The test has the same error, because it was copied. The result, which I confirmed: it **passes with the error and fails when someone corrects the code**.

Write the expected number, calculated by hand or given by whoever knows the rule: `assertEquals(10800, ...)`.

### 2. Test a private method

With reflection, or by making the method public "only for the test". It breaks in any reorganization, even without an error. Test the public method that uses it. If the private one has many rules, it deserves its own class.

### 3. Create a getter only for the test

If nobody else needs the field, the test is looking inside the object. Verify the effect: after `promote()`, does `discount()` return 5%?

### 4. Depend on the current time

`Instant.now()` inside the rule makes it impossible to test the exact limit. Receive a `Clock`:

```java
record Token(Instant expires) {
  boolean isValid(Clock clock) {
    return clock.instant().isBefore(expires);
  }
}

@Test
void expiresAtTheExactInstant() {
  var now = Instant.parse("2026-12-24T10:00:00Z");
  var clock = Clock.fixed(now, ZoneOffset.UTC);

  assertTrue(new Token(now.plusSeconds(1)).isValid(clock));
  assertFalse(new Token(now).isValid(clock));
}
```

In production, pass `Clock.systemUTC()`. The same idea serves for random numbers: receive a `RandomGenerator`.

### 5. Have code for tests in production

```java
if (!isTestEnvironment) {
  mailer.send(email);
}
```

The most important line is exactly the one that the test does not run, and a wrong configuration turns it off for real customers. Use an interface: the real one in production, a substitute in the test.

### 6. Wait with `Thread.sleep`

Two seconds may be too much on your computer and too little in the CI. Wait for the **condition**, with Awaitility:

```java
await().atMost(Duration.ofSeconds(5)).until(() -> repository.count() == 1);
```

It continues as soon as the condition is true. Other causes are in `flaky-tests-causes-and-fixes`.

### A quick list for the review

| If you see | Ask |
|---|---|
| a calculation in the expected value | is it the same as the code? |
| `setAccessible(true)` | which public method shows this effect? |
| `now()` in the rule | what happens at midnight? |
| `sleep` | which condition are we waiting for? |
| `if` or `for` in the test | are there two tests here? |

## Trade-offs

- **In old code, use what is possible.** A test by reflection is better than none before a large change. Delete it afterwards.
- **A package-private method can be tested directly** when it is a real part with its own rule. The problem is testing details, and not the visibility.
- **A calculation in the expected value is acceptable for properties,** such as "the total is never negative". It does not repeat the formula.

## Lab

In this lab you get `Membership`, `TaxCalculator` and `Receipt` **already built and working**. There is no production code to write: your job is to write tests that deliberately avoid three anti-patterns from the article: testing private state, leaking domain knowledge into the test's expected value and depending directly on the system clock. The core idea is to feel that the "obvious" way to write each of these tests is exactly the wrong one, and that the production code was already designed to allow the right way.

**The scenario**

Three small classes, each illustrating one of the anti-patterns.

- `Membership`: starts as `STANDARD`. `upgrade()` switches to `PREMIUM`, and `discountRate()` returns 0 or 0.15 depending on the level. The `level` field is private with NO getter, on purpose. `renew(Clock)` stores `renewedAt` using the clock passed as a parameter (no `Clock.systemDefaultZone()` inside), and `getRenewedAt()` returns it.
- `TaxCalculator`: a pure calculation, no I/O, with an 8% rate and rounding to 2 places.
- `Receipt`: formats subtotal, tax and total into a string, using a `TaxCalculator`.
- `AntiPatternsTest`: three `@Nested` groups, one per anti-pattern, each with a comment explaining the trap.

**What you will do, step by step**

1. **Do not test private state (TODO-00).** In `WhenTestingUpgrade`, create a `new Membership()` and check `discountRate()` equals `BigDecimal.ZERO`. Call `upgrade()` and check `discountRate()` equals `new BigDecimal("0.15")`. Do not add or use a getter for `level`: asserting through what a real caller observes keeps the test alive even if the internal representation changes.
2. **Do not leak domain knowledge (TODO-01).** In `WhenComputingTax`, add a `@CsvSource` with `subtotal, expectedTax` rows computed by hand, covering at least 10.00, 25.50, 100.00 and 0.00. Never derive the expected value with `subtotal.multiply(RATE)` inside the test: that would copy `TaxCalculator`'s formula (and its bug, if any) and the test could never catch it.
3. **Do not depend on the clock (TODO-02).** In `WhenRenewing`, build `Clock.fixed(Instant.parse("2020-01-01T00:00:00Z"), ZoneOffset.UTC)`, call `membership.renew(fixedClock)` and check that `getRenewedAt()` is exactly that `Instant`. Comparing against `Instant.now()` would make the test nondeterministic.

**How you know you are done**

`mvn test` is all green. You can explain why each of the three tests would be easier to write the wrong way, and what in the production code (the missing getter, the isolated rate, the `Clock` parameter) made the right way possible.

**Optional challenges**

- **TODO-03:** test `Receipt.summarize()` with a real `TaxCalculator` (no mock, because it has no I/O and doubling it would only add indirection) and a hand-written expected string: `"Subtotal: 50.00, Tax: 4.00, Total: 54.00"`.

**Prerequisites:** JUnit 5 fundamentals (`@Test`, `@Nested`, `@ParameterizedTest`) and reading `Membership`, `TaxCalculator` and `Receipt` in `src/main/java`, noting which fields have getters and which do not.

**How to run it:** clone the repository, go into `testing-concepts/unit-testing-anti-patterns` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/unit-testing-anti-patterns test`). The test methods start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020) — Chapter 11 "Unit testing anti-patterns", pp. 259-273
- [java.time.Clock — Java SE Platform API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/time/Clock.html)
- [Mockito — CALLS_REAL_METHODS / partial mocking](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/Mockito.html)
