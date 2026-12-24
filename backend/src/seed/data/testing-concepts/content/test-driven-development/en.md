---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In TDD, you write the test **before** the code, in very small steps. The advantage is not only having tests: it is being sure that each test can fail, and thinking about how to use the code before writing it. This lesson makes a complete example, with the real messages.

## Use Cases

- Write a calculation with many rules.
- Correct a bug and guarantee that it does not return.
- Change old code that has no tests.

## Deep Dive

### The cycle

1. **Red:** write a small test and **see it fail**.
2. **Green:** write the simplest code that makes it pass.
3. **Clean:** improve the code, with the tests passing.

Each round takes a few minutes.

### An example: split a bill

Split a value in cents among several people.

**Round 1.** The simplest case:

```java
@Test
void splitsAnExactValue() {
  assertEquals(List.of(50, 50), split(100, 2));
}
```

The simplest code that passes is `total / people` for each one.

**Round 2.** What if it does not divide exactly?

```java
@Test
void doesNotLoseCents() {
  assertEquals(List.of(34, 33, 33), split(100, 3));
}
```

I ran it, and it failed:

```
expected: <[34, 33, 33]> but was: <[33, 33, 33]>
```

One cent disappeared. The test found it before the code went to anyone. Now the correction:

```java
static List<Integer> split(int total, int people) {
  var parts = new ArrayList<Integer>();
  for (int i = 0; i < people; i++) {
    parts.add(total / people + (i < total % people ? 1 : 0));
  }
  return parts;
}
```

**Round 3.** What if there is nobody? The code returned an empty list, and the money disappeared without an error. A new test, `assertThrows(IllegalArgumentException.class, () -> split(100, 0))`, fails, and then comes the validation.

### Why seeing it fail matters

A test that was born passing can be testing nothing. In `test-quality-and-testable-code`, `assertThat(total)` without a comparison passed with any value. Whoever saw the test in red knows that it works.

And read the message: it must fail **for the expected reason**. A compilation error or a `NullPointerException` in the preparation does not count.

### To correct a bug

This is the best place to start with TDD, even in a project without tests:

1. Write a test that reproduces the bug. It fails.
2. Correct the code. It passes.
3. The bug does not return without somebody noticing.

### In old code without tests

You do not know what is correct, but you know what the code **does today**. Write a test with any expected value, see the real result in the message and copy it to the test. Do this with some varied cases. Now you can change the structure and notice if something changed.

## Trade-offs

- **It does not serve for exploring.** If you do not know yet what to build, make a draft without tests, learn from it and discard it. Then start with TDD.
- **It works best with rules and calculations.** For a screen or a configuration, testing afterwards is common.
- **Do not skip the cleaning.** Only red and green produce code that works and is difficult to change.

## Documentation Links

- [Test-Driven Development — Martin Fowler](https://martinfowler.com/bliki/TestDrivenDevelopment.html) — doc
- [JUnit 5 User Guide — Writing Tests](https://docs.junit.org/current/user-guide/#writing-tests) — doc
- [JUnit in Action, 3rd Ed. — Ch. 20, "Test-driven development with JUnit 5," pp. 405–436 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
