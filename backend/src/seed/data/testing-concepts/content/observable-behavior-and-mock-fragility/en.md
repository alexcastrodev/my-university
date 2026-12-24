---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Mocks are not bad. What makes a test fragile is verifying a call that **nobody outside sees**. This lesson shows how to separate the visible behavior from the internal details and gives one question to use before each `verify`.

## Use Cases

- Decide if a `verify` should exist.
- Correct a test that breaks in each refactoring.
- Review tests with many mocks.

## Deep Dive

### The question

> If I remove this call and get the same result in another way, will someone outside notice?

- **Yes:** it is visible behavior. Verify it.
- **No:** it is an internal detail. Verify the result.

### An example

```java
class Purchases {
  private final Stock stock;
  private final Mailer mailer;

  Purchases(Stock stock, Mailer mailer) {
    this.stock = stock;
    this.mailer = mailer;
  }

  boolean buy(String email, String product, int quantity) {
    if (!stock.remove(product, quantity)) {
      return false;
    }
    mailer.sendReceipt(email, product, quantity);
    return true;
  }
}
```

| Call | Who notices | Test |
|---|---|---|
| `mailer.sendReceipt(...)` | the customer, in the e-mail box | `verify` |
| `stock.remove(...)` | nobody: what matters is the final stock | compare the stock |

```java
@Test
void sellsAndSendsTheReceipt() {
  var stock = new Stock(Map.of("pen", 10));
  var mailer = mock(Mailer.class);

  boolean sold = new Purchases(stock, mailer).buy("ana@example.com", "pen", 4);

  assertTrue(sold);
  assertEquals(6, stock.quantityOf("pen"));
  verify(mailer).sendReceipt("ana@example.com", "pen", 4);
}
```

The `Stock` is real. If tomorrow the removal is called `reserve`, or is done in two steps, the test continues to pass.

### Do not verify a question

This is the most common mistake:

```java
when(users.count()).thenReturn(10);

var report = new Reports(users).create();

assertEquals(10, report.users());
verify(users).count();   // remove
```

The previous line already proves that the count was used. The `verify` only adds a reason to break: a cache or another query would give the same report.

The rule comes from separating the methods into two types:

| Type | Example | In the test |
|---|---|---|
| **question**: returns something | `find`, `count` | `when`, never `verify` |
| **order**: does something outside | `send`, `charge`, `publish` | `verify` |

### What this costs, measured

In the experiment of `four-pillars-of-a-good-unit-test`, a test with only `verify` in an internal class:

- **failed** in a refactoring without any error;
- **passed** with an error in the discount and with an error in the taxes.

It is the worst combination possible.

### If there are too many internal details visible

When the test needs to know the order of the calls, the class may be showing too much. For example, forcing whoever uses it to call `normalize` before `rename`. Do both inside a single method. The code and the test become simpler.

## Trade-offs

- **"Outside" depends on where you look from.** For a library, each public method is visible. For an application, only the API, the messages and the screen.
- **Sometimes an internal call is the requirement.** "Consult the paid service only once" justifies a `verify(service, times(1))`, because the cost is visible.
- **A log is a detail, except when someone depends on it,** such as an audit record required by law.

## Lab

In this lab you get `TransferService` **already built and working**. Your job is to test it by applying the article's boundary rule: only mock communications that cross the application boundary and stay observable to something outside it. `Ledger` (in-process) is never mocked in this lab; `AuditGateway` (the true system boundary) is the only thing that is. The core idea is to feel that verifying internal calls makes a test fragile, while asserting the observable outcome lets it survive refactoring.

**The scenario**

A transfer debits an account and, only if that works, notifies an audit system.

- `Ledger`: an in-process collaborator that keeps balances in memory (`openAccount`, `hasSufficientFunds`, `debit`, `balanceOf`). No outside client talks to it, it is an implementation detail.
- `AuditGateway`: an interface (`logTransfer(accountId, amountCents)`) standing in for an out-of-process audit system. Something outside is really watching that call, so it is observable behavior.
- `TransferService.transfer(accountId, amountCents)`: returns `false` without touching anything when the balance is short; otherwise it debits the `Ledger`, calls `logTransfer` and returns `true`.
- `TransferServiceTest`: has only `mockAuditGateway` as a `@Mock` (with `MockitoExtension`), and a factory method `createLedgerWithBalance(...)` to implement.

**What you will do, step by step**

1. **Build a real ledger (TODO-00).** In `createLedgerWithBalance`, create a new `Ledger`, call `openAccount(accountId, startingBalanceCents)` and return it. It is a real object, never a mock, and every test goes through here.
2. **A successful transfer (TODO-01).** With `createLedgerWithBalance("acct-1", 1000)`, build `new TransferService(ledger, mockAuditGateway)`, call `transfer("acct-1", 400)` and check that it returns `true` and that `ledger.balanceOf("acct-1")` is 600, the real ledger's state. Only then `verify` `logTransfer("acct-1", 400)` on the gateway: here `verify` is legitimate because the gateway is the boundary.
3. **Insufficient balance (TODO-02).** With only 100 cents, `transfer("acct-1", 400)` returns `false` and the balance is still 100. Use `Mockito.verifyNoInteractions(mockAuditGateway)` to prove the boundary was never touched.
4. **Transfer the exact balance (TODO-03).** Avoid the tempting but fragile alternative of mocking `Ledger` and doing `verify(mockLedger).debit(...)`, because no client asked for "call `debit()`". With a real ledger of 500, do `transfer("acct-1", 500)`, check `true` and that `balanceOf("acct-1")` is 0. The test looks at the outcome, not at the internal call that produced it.

**How you know you are done**

`mvn test` is all green. You can explain why renaming `Ledger.debit()` would not break your tests, and why the `AuditGateway` `verify` is acceptable while a `Ledger` `verify` would not be.

**Optional challenges**

- **TODO-04:** with 1000 cents, do `transfer("acct-1", 100)` twice and use `Mockito.verify(mockAuditGateway, Mockito.times(2))` to confirm two calls to `logTransfer("acct-1", 100)`. Counting calls is legitimate because what is verified is the boundary.

**Prerequisites:** the `test-doubles-stubs-and-mocking` lab (Mockito `@Mock`, `when()`, `verify()`), the observable behavior and mock fragility article (mock vs stub, intra-system vs inter-system) and reading `TransferService`, `Ledger` and `AuditGateway` in `src/main/java`.

**How to run it:** clone the repository, go into `testing-concepts/observable-behavior-and-mock-fragility` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/observable-behavior-and-mock-fragility test`). The factory throws `UnsupportedOperationException` and the tests start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020) — Chapter 5 "Mocks and Test Fragility", sections 5.1-5.4, pp. 92-118 — book
- [Mockito API — `Mockito` class](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/Mockito.html) — doc
- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) — doc
