---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In BDD, the team agrees on the behavior with **examples** before programming. Cucumber transforms these examples, written in common language, into tests. This lesson shows how to assemble it with JUnit 6, what happens when something is wrong and when it is **not** worth using.

## Use Cases

- Agree on a rule with whoever knows the business.
- Have examples that people who do not program can read.
- Decide between Cucumber and a common test.

## Deep Dive

I ran everything with Cucumber 8.1 and JUnit 6.1.

### The conversation comes first

The most useful part of BDD does not need a tool. Before programming, ask for examples: "what if the coupon has expired?", "what if there are two?". The questions without an answer appear now, and not in production.

### The example becomes a file

In `src/test/resources/features/coupons.feature`:

```gherkin
Feature: Coupons

  Scenario: A valid coupon gives 10% off
    Given a cart with 1000 cents
    When the customer uses the coupon "TEN"
    Then the total is 900 cents
```

`Given` is the situation, `When` is the action, `Then` is the result.

### Each sentence calls a method

```java
public class CouponSteps {
  private int total;

  @Given("a cart with {int} cents")
  public void aCart(int cents) {
    total = cents;
  }

  @When("the customer uses the coupon {string}")
  public void usesTheCoupon(String coupon) {
    total = Coupons.apply(coupon, total);
  }

  @Then("the total is {int} cents")
  public void theTotalIs(int expected) {
    assertEquals(expected, total);
  }
}
```

`{int}` and `{string}` take the values from the sentence. The class that runs everything stays in the same package:

```java
@Suite
@IncludeEngines("cucumber")
@SelectPackages("features")
class CucumberTest {}
```

Dependencies: `cucumber-java`, `cucumber-junit-platform-engine` and `junit-platform-suite`.

### Several examples of the same rule

```gherkin
  Scenario Outline: Coupons
    Given a cart with <before> cents
    When the customer uses the coupon "<coupon>"
    Then the total is <after> cents

    Examples:
      | before | coupon | after |
      | 1000   | TEN    | 900   |
      | 1000   | WRONG  | 1000  |
```

### What happens when something is wrong

| Situation | Result |
|---|---|
| a sentence without a method (`the client` in the place of `the customer`) | fails, and shows the code of the method that is missing |
| a method that throws `PendingException` | fails |
| wrong folder in `@SelectPackages` | fails: `NoTestsDiscoveredException` |
| a `static` field in the class of the steps | **the value passes from one scenario to another** |

Cucumber creates a new object for each scenario, so common fields start clean. `static` does not.

### Write behavior, not clicks

```gherkin
# bad: it breaks when the screen changes
When I click on the field "coupon" and type "TEN" and click on "Apply"

# good
When the customer uses the coupon "TEN"
```

### When not to use it

If only programmers read the files, a test with JUnit and a good name says the same thing, with one file fewer and with the help of the IDE. Use Cucumber when somebody from the business reads or writes the examples **for real**.

## Trade-offs

- **It is one more layer to maintain:** the sentence and the method. Few scenarios, of the important rules.
- **The combinations stay in unit tests.** 40 lines of `Examples` with a complete application are slow.
- **You can have the examples without the tool.** A table in the task and a `@ParameterizedTest` solve many cases.

## Documentation Links

- [Cucumber — official documentation](https://cucumber.io/docs/cucumber/) — doc
- [Gherkin reference — Cucumber docs](https://cucumber.io/docs/gherkin/reference/) — doc
- [`cucumber-junit-platform-engine` (JUnit 5 integration) — GitHub](https://github.com/cucumber/cucumber-jvm/blob/main/cucumber-junit-platform-engine/README.md) — doc
- [JUnit in Action, 3rd Ed. — Ch. 21, "Behavior-driven development with JUnit 5," pp. 437–470 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
