---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A test should not charge a real card or send an e-mail. In the place of these parts, you put a substitute. This lesson shows the three types that you really use, when each one is the right choice, and the surprises of Mockito that make a wrong test pass.

## Use Cases

- Test a purchase without calling the payment company.
- Simulate an error that is difficult to cause, such as a refused card.
- Verify that an e-mail was sent, or was not.

## Deep Dive

I ran everything with Mockito 5.25, JUnit 6.1 and Java 25.

### The three types

| Type | What it does | When to use it |
|---|---|---|
| **stub** | returns a fixed answer | the class needs a value to continue |
| **mock** | records the calls, to be checked | the call **is** the result: send, charge |
| **fake** | works for real, but in a simple way | the test saves and reads several times |

With Mockito, the same object can be a stub and a mock: `when` makes the first, and `verify` the second.

### Stub and mock

```java
@ExtendWith(MockitoExtension.class)
class CheckoutTest {
  @Mock PaymentGateway gateway;
  @Mock Mailer mailer;

  @Test
  void sendsReceiptWhenPaymentIsAccepted() {
    when(gateway.charge("ana", 1700)).thenReturn(true);

    new Checkout(gateway, mailer).pay("ana", 1700);

    verify(mailer).sendReceipt("ana", 1700);
  }

  @Test
  void doesNotSendReceiptWhenPaymentIsRefused() {
    when(gateway.charge("ana", 1700)).thenReturn(false);

    new Checkout(gateway, mailer).pay("ana", 1700);

    verify(mailer, never()).sendReceipt(anyString(), anyInt());
  }
}
```

The rule: **`when` for questions, `verify` for orders.** Do not verify `gateway.charge` with `verify` only because it was called. If the receipt went out, the charge was made.

### Fake

```java
class FakeProducts implements Products {
  private final Map<String, Product> data = new HashMap<>();

  @Override
  public void save(Product product) {
    data.put(product.id(), product);
  }

  @Override
  public Optional<Product> find(String id) {
    return Optional.ofNullable(data.get(id));
  }
}
```

It has a few lines, serves many tests and does not repeat `when`. For SQL, it does not replace a real database.

### What a mock returns without `when`

| Type of the method | Value |
|---|---|
| `Optional` | `Optional.empty()` |
| `List` | empty list |
| `int`, `boolean` | `0`, `false` |
| `String` and your objects | `null` |

A `NullPointerException` in a test with mocks is usually a missing `when`, or one with another argument: `when(find(1))` does not serve for `find(2)`.

### Surprises that I confirmed

- **`MockitoExtension` finds `when` that nobody used** and fails with `UnnecessaryStubbingException`. This is good: it shows that the test does not do what you think. Without the extension, there is no warning.
- **A mock keeps the reference, not a copy.** If the code passes a list and then clears it, `verify` sees the empty list.
- **`when(spy.method())` executes the real method.** Use `doReturn(value).when(spy).method()`.
- **Do not mix a value and `any()`.** `f(anyInt(), "x")` gives `InvalidUseOfMatchersException`. Use `f(anyInt(), eq("x"))`.
- `final` classes and records can be mocked, without configuration.

### The Java 25 warning

Mockito modifies classes while the tests run, and Java warns that this will be forbidden in the future:

```text
Mockito is currently self-attaching to enable the inline-mock-maker.
This will no longer work in future releases of the JDK.
```

In Maven, declare it as an agent:

```xml
<plugin>
  <artifactId>maven-dependency-plugin</artifactId>
  <executions>
    <execution>
      <goals><goal>properties</goal></goals>
    </execution>
  </executions>
</plugin>
<plugin>
  <artifactId>maven-surefire-plugin</artifactId>
  <configuration>
    <argLine>-javaagent:${org.mockito:mockito-core:jar}</argLine>
  </configuration>
</plugin>
```

If you use JaCoCo, start with `@{argLine}`, as shown in `test-quality-and-testable-code`.

## Trade-offs

- **A mock repeats what you believe about the other system.** If the real one behaves in a different way, the test passes and production fails. For HTTP, prefer WireMock (see `testing-http-clients-with-wiremock`).
- **Do not mock classes without side effects.** For a record, a list or a calculation, use the real object.
- **Do not mock a library that is not yours.** Create a small interface of yours, and mock it.
- **Many mocks in a test are a signal about the class,** not about the test.

## Lab

In this lab you get `CheckoutService` **already built and working**. Your job is to test it with both kinds of test double the article distinguishes: a hand-written **stub** with fixed behavior and **Mockito mocks** with behavior scripted per test. The core idea is to feel the difference: the stub is written once and serves any test that needs a gateway that always approves, while the mock is tuned per scenario and lets you verify interactions.

**The scenario**

`CheckoutService` charges a customer through a `PaymentGateway` and notifies them through a `ReceiptSender`. Both come in through the constructor, which is what lets you swap them for doubles instead of calling a real payment processor.

- `CheckoutService.checkout(customerId, amountCents)`: throws `IllegalArgumentException` if the amount is not positive, charges through the gateway, and if declined sends "Payment declined" and throws `IllegalStateException`. If approved, it sends the receipt and returns the transaction id.
- `PaymentGateway.charge` returns a `PaymentResult(approved, transactionId)`. `ReceiptSender.send(customerId, message)` has a single abstract method.
- `StubPaymentGateway` (in `src/test/java`): the stub, still to be implemented.
- `CheckoutServiceTest`: already declares `mockGateway` and `mockReceiptSender` with `@Mock` and `MockitoExtension`.

**What you will do, step by step**

1. **Write the stub (TODO-00).** In `StubPaymentGateway.charge`, always approve by returning a `PaymentResult` with `transactionId` "TXN-STUB", whatever the customer or amount.
2. **Coarse-grained test with the stub (TODO-01).** Build a `CheckoutService` with `new StubPaymentGateway()` and a `ReceiptSender` that does nothing (a lambda `(customerId, message) -> {}`). Check that `checkout("cust-1", 500)` returns "TXN-STUB". No Mockito.
3. **Script an approval (TODO-02).** With `when(...).thenReturn(...)`, make `mockGateway.charge("cust-1", 500)` return an approved result with id "TXN-1", call `checkout` and check that it returns "TXN-1".
4. **Script a decline (TODO-03).** Make the gateway return `approved = false`, check that `checkout` throws `IllegalStateException` and use `Mockito.verify(...)` to prove `mockReceiptSender.send` was called with the customer id and the exact message "Payment declined".
5. **Prove validation comes first (TODO-04).** Check that `checkout("cust-1", 0)` throws `IllegalArgumentException` and use `Mockito.verifyNoInteractions(mockGateway, mockReceiptSender)` to prove neither collaborator was touched.

**How you know you are done**

`mvn test` is all green. You can explain when a stub is enough and when a mock is the right tool, and why the test in step 5 must verify the absence of interactions instead of looking at a return value.

**Optional challenges**

- **TODO-05:** write a test that verifies the exact arguments `mockGateway.charge(...)` was called with, that is, the collaborator's input and not just the output of `checkout()`.

**Prerequisites:** JUnit 5 fundamentals (`@Test`, `assertThrows`) and reading `CheckoutService`, `PaymentGateway`, `ReceiptSender` and `PaymentResult` in `src/main/java` before writing any test.

**How to run it:** clone the repository, go into `testing-concepts/test-doubles-stubs-and-mocking` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/test-doubles-stubs-and-mocking test`). The stub throws `UnsupportedOperationException` and the tests start with `fail("TODO-NN: not implemented yet")`, so the red tests show what is left.

## Documentation Links

- [Mockito — official site](https://site.mockito.org) — doc
- [Mockito API — `Mockito` class](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/Mockito.html) — doc
- [JUnit in Action, 3rd Ed. — Ch. 7, "Coarse-grained testing with stubs," pp. 123–137 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
- [JUnit in Action, 3rd Ed. — Ch. 8, "Testing with mock objects" (Mockito, pp. 166–169), pp. 138–170 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
