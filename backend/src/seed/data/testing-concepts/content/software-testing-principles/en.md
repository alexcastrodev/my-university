---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A test is code that runs your code and compares the result with what you expected. This lesson presents the basic ideas: the types of test, how to choose the values and what makes a test reliable. It is the starting point of this track.

## Use Cases

- Write the first tests of a project.
- Choose which values to test, without testing all of them.
- Understand the names that the team uses: unit, integration, acceptance.

## Deep Dive

### What a test looks like

The rule: orders **from** 100.00 have free shipping. The others pay 15.00. The values are in cents.

```java
@Test
void smallOrderPaysShipping() {
  int price = shipping(5_000);

  assertEquals(1_500, price);
}
```

It prepares, executes and compares. If somebody breaks the rule tomorrow, the test fails and tells you before the customer does.

### Choose the values at the limit

This code has an error:

```java
static int shipping(int cents) {
  return cents > 10_000 ? 0 : 1_500;   // should be >=
}
```

An order of exactly 100.00 pays shipping. I tried to find the error in two ways:

| Values | Found the error |
|---|---|
| 100 random values, from 0 to 200.00 | in **6** of 1,000 attempts |
| 3 values: 99.99, 100.00 and 100.01 | **always** |

Errors live at the limits: `>` in the place of `>=`, an empty list, the last day of the month. For each rule, test **just before, exactly at and just after**:

```java
@ParameterizedTest
@CsvSource({
    " 9999, 1500",
    "10000,    0",
    "10001,    0"
})
void ordersFrom100HaveFreeShipping(int total, int expected) {
  assertEquals(expected, shipping(total));
}
```

And for the rest, one example of each group is enough: a small order, a large order, a negative value.

### Two ways to look for cases

- **From the outside (black box):** you read the rule and do not look at the code. It finds what is **missing** in the code.
- **From the inside (white box):** you look at the code and test each path. It finds errors in cases that the rule did not mention.

Start from the outside. Then see in the coverage which paths were left without a test (see `test-coverage-and-its-limits`).

### The types of test

| Type | What runs | Question |
|---|---|---|
| **unit** | a small part, in memory | is this rule correct? |
| **integration** | your code with a real database or another system | do the parts fit together? |
| **system** | the whole application | does the complete path work? |
| **acceptance** | the whole application, from the point of view of the customer | is this what was requested? |

How many of each one to have is the subject of `test-pyramid-strategy`.

### What makes a test reliable

- **It gives the same result every time.** It does not depend on the time, on the order or on the internet.
- **It is independent.** It runs alone and does not need another one before it.
- **It fails when the code is wrong.** Break the code on purpose and see if the test notices.

A test that fails once in a while is worse than none: the team learns to ignore it.

## Trade-offs

- **Tests show errors, but do not prove that there are none.** They only prove the cases that you thought of.
- **Each test is code to maintain.** Start with what would cost the most if it broke: money, access, data.
- **The names change from team to team.** What matters is to agree on what each one runs, and how long it can take.

## Documentation Links

- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) — doc
- [Selenium — official site](https://www.selenium.dev) — doc
- [JUnit in Action, 3rd Ed. — Ch. 5, "Software testing principles," pp. 87–98 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
