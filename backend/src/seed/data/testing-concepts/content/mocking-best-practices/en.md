---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have already decided that a call must be verified with a mock, such as sending an e-mail. This lesson shows how to do it well: in a way that notices a double charge and a wrong field in the JSON. I tested each case.

## Use Cases

- Guarantee that a card is not charged twice.
- Verify the content of a message published in a queue.
- Test the integration with the SDK of another company.

## Deep Dive

I ran everything with Mockito 5.25.

### Verify the quantity

I tested a code that, by mistake, sends the same e-mail twice:

| Verification | Result |
|---|---|
| `verify(mailer).send("ana", "hi")` | **fails**: it notices the repetition |
| `verify(mailer, atLeastOnce()).send("ana", "hi")` | passes |

`verify` without anything else means "exactly once". Prefer it. `atLeastOnce` hides a double charge.

And test the opposite case: when the purchase is refused, `verify(mailer, never()).send(any(), any())`.

### Verify the content

`anyString()` in a `verify` accepts even an empty text. Pass the exact value. For an object with several fields, capture it:

```java
var message = ArgumentCaptor.forClass(OrderPlaced.class);
verify(publisher).publish(message.capture());

assertEquals("A1", message.getValue().orderId());
assertEquals(1700, message.getValue().total());
```

If it is a record, comparing directly is even simpler: `verify(publisher).publish(new OrderPlaced("A1", 1700))`.

### Put the substitute as far as possible

This is the choice that changes the most what the test finds. My class sent this JSON, with an error in the name of the field:

```json
{"adress": "ana", "text": "hi"}
```

| Where the substitute was | Result |
|---|---|
| in my interface `Mailer` | **passes** |
| in a false HTTP server | fails |

With the mock in the interface, the class that builds the JSON never ran. Use the two levels:

- **One or a few tests of the client,** with a false HTTP server (`testing-http-clients-with-wiremock`): address, JSON, errors, timeout.
- **The other tests,** with a mock of your interface, which is quick and simple.

### Do not mock what is not yours

A class of a payment SDK can have dozens of methods and rules that you do not know. With a mock, you test what you **imagine** about it.

Create a small interface with only what you need:

```java
interface Payments {
  Receipt charge(String customer, int cents);
}
```

A class implements it with the SDK. When the SDK changes, only this class changes, and the tests of the rest do not.

### Where mocks should not be

In a class with business rules. If it needs a mock, it decides and acts at the same time. Separate the two (see `functional-architecture-and-testability`).

## Trade-offs

- **How many mocks per test?** There is no limit. If a purchase charges, sends and publishes, there are three. What matters is that all of them are at the edge of the application.
- **A substitute written by you can read better** when many tests repeat the same `verify`. For example, `mailer.assertReceiptSentTo("ana")`.
- **`InOrder` only when the order is a requirement,** such as charging before delivering.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020) — Chapter 9 "Mocking Best Practices", Sections 9.1-9.2, pp. 217-228 — book
- [Mockito API — `Mockito` class](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/Mockito.html) — doc
- [Mockito API — `Times` verification mode](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/verification/Times.html) — doc
