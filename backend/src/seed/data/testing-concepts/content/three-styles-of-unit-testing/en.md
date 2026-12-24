---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A test can verify three things: the value that a method **returns**, the **state** of the object afterwards, or a **call** to another object. This lesson shows the three and a simple order of preference: result, state and, only at the end, the call.

## Use Cases

- Choose what to verify in a new test.
- Reduce the number of `verify` in a project.
- Change a method so that it becomes easier to test.

## Deep Dive

I ran the examples with JUnit 6.1 and Mockito 5.25.

### 1. By the result

```java
@Test
void addsTheShipping() {
  assertEquals(5990, Prices.withShipping(4991));
}
```

One value goes in, another comes out. There is nothing to prepare and nothing to clean. It is the easiest test to read and the one that breaks least.

It works when the method does not change anything outside it.

### 2. By the state

```java
@Test
void addsTheProductToTheCart() {
  var cart = new Cart();

  cart.add("pen");

  assertEquals(List.of("pen"), cart.products());
}
```

The method changes the object, and the test asks how it ended up. Use the same methods that the rest of the application uses. If the only way to see it is a getter created for the test, look for another effect: after adding, does the total change?

With a repository, the state is in the database: save, read and compare.

### 3. By the call

```java
@Test
void sendsTheReceipt() {
  var mailer = mock(Mailer.class);

  new Receipts(mailer).send("ana@example.com", 1700);

  verify(mailer).send("ana@example.com", "Total: 1700");
}
```

The effect is outside the application, and there is no value to look at. The call itself is the result.

### How to choose

| The method | Verify |
|---|---|
| calculates or decides something | the result |
| changes an object or the database | the state |
| talks to another system: e-mail, payment, queue | the call |
| calls another class **of yours** | the result of the two together |

The last line is where most of the bad tests are. In the experiment of `four-pillars-of-a-good-unit-test`, the test that verified an internal call failed in a refactoring without any error, and passed with a wrong calculation.

### Move from the third to the first

A method that calculates **and** sends forces you to use a mock to test the calculation. Divide it:

```java
String text = Receipts.textFor(order);
mailer.send(order.email(), text);
```

Now the text is tested by the result, with as many cases as you want, and only one test needs the mock. `functional-architecture-and-testability` continues this idea.

## Trade-offs

- **Do not turn everything into a pure function.** A cart that changes is natural in Java. Testing by the state is good.
- **A `verify` accepts little.** If the order of the parameters changes, the test breaks, even with everything working.
- **`verifyNoMoreInteractions` is almost always too much.** It fails when someone adds a harmless call.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020) — Chapter 6 "Styles of Unit Testing", pp. 119-128
- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/)
- [java.util.List (Java SE 25 & JDK 25)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/List.html)
