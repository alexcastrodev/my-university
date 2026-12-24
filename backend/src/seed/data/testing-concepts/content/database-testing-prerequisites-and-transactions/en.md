---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Putting `@Transactional` in a test is practical: the data disappears at the end. But the test then runs inside a transaction that does **not exist in production**, and three common errors disappear. This lesson shows each one, measured, and says when to use the annotation.

## Use Cases

- Discover why a function works in the test and not in production.
- Prove that an error undoes all the changes.
- Prepare the database of the tests with the same tables as production.

## Deep Dive

I ran everything with Spring Boot 4.2.1 and PostgreSQL 17.

### First: the same tables as production

Create the tables of the test with the **same migrations** (Flyway or Liquibase) that run in production. With `ddl-auto=create`, Hibernate invents the tables, and an error in the migration only appears in the deploy.

Use `spring.jpa.hibernate.ddl-auto=validate`: the application refuses to start if an entity does not match the table.

### Three errors that `@Transactional` hides

This service forgot the annotation:

```java
@Service
class Profiles {
  private final Customers customers;

  Profiles(Customers customers) {
    this.customers = customers;
  }

  // @Transactional is missing here
  void rename(Long id, String name) {
    customers.findById(id).orElseThrow().setName(name);
  }
}
```

Without a transaction, nobody saves the change. I ran the same tests in two ways:

| Situation | Test with `@Transactional` | Test without it, as in production |
|---|---|---|
| `rename` without a transaction in the service | name changed: **passes** | the name did not change |
| read a `lazy` list outside the service | **passes** | `LazyInitializationException` |
| e-mail sent in a `@TransactionalEventListener` | **0 e-mails** | 1 e-mail |

In the first two, the test lends its transaction to the code. In the third, it is the opposite: the transaction of the test is never confirmed, so the event "after the commit" never happens.

### When to use each one

| What you test | `@Transactional` in the test |
|---|---|
| a query or a mapping | yes, it is practical |
| a service that saves, publishes or can fail in the middle | **no** |
| an application on a real port | **no**: it does not work |

About the last line: with `RANDOM_PORT`, the server uses another thread and another transaction. I saved a customer in a test, and it was still there in the next one.

### Prove that an error undoes everything

```java
@Test
void aRefusedTransferChangesNothing() {
  assertThrows(IllegalStateException.class,
      () -> transfers.transfer(checkingId, closedId, 5_000));

  assertEquals(10_000, accounts.findById(checkingId).orElseThrow().getBalanceCents());
}
```

The class does not have `@Transactional`. This way, the reading goes to the database, after the end of the transaction of the service. The cost is to clean the data yourself (see `database-testing-lifecycle-and-scope`).

### A trap with a base class

I put the tests in a base class and `@Transactional` only in the subclass. The inherited tests ran **without** a transaction, and the data remained in the database. The annotation is valid for the methods of the class where it is, and of its subclasses, but not for the methods written in the class above. The same happens with your services.

To be sure, `TestTransaction.isActive()` answers inside the test.

## Trade-offs

- **Without `@Transactional`, a test depends on a good cleaning.** It is worth it: it runs as in production.
- **You do not need to change all the tests.** Start with those of services that save in more than one table.
- **`open-in-view` hides the second error on the web.** Spring Boot leaves it on, and the error appears only in tasks and queues.

## Lab

In this lab you get `TransferService` **already built and working** and two test classes with methods that fail on purpose. Your job is to prove that the transaction boundary really works, and to understand why the way you write the *test* decides whether that proof is real or a coincidence. The core idea: a NON-`@Transactional` test class lets `transfer()` run in its own real transaction, and a `@Transactional` class gets an automatic rollback of every test, with no manual cleanup.

**The scenario**

Moving money between accounts as a single atomic operation.

- `Account`: an entity with `owner` (unique), `balanceCents` and `closed`. `debit` and `credit` change the balance.
- `AccountRepository`: a JPA repository with `findByOwner`, which returns an `Optional`.
- `TransferService.transfer(from, to, amountCents)`: a `@Transactional` method that debits the source and then throws `IllegalStateException` if the destination account is closed. The exception must undo the debit.
- `TransferServiceTest` (`@SpringBootTest`, not `@Transactional`) and `TransactionRollbackTest` (`@SpringBootTest` with `@Transactional` on the class) are the tests to complete.

Read the class comment of `TransferServiceTest`. If it were transactional, `transfer()` (propagation `REQUIRED`) would join the test's transaction instead of opening its own, and re-reading the balance inside the same test could still see the debit that was not rolled back yet. The test would pass or fail for the wrong reason. The cost of keeping the class non-transactional is manual cleanup: `tearDown()` already calls `deleteAll()`.

**What you will do, step by step**

1. **Prove the rollback (TODO-00).** In `TransferServiceTest`, call `transferService.transfer(checkingId, closedId, 5_000)` and check that it throws `IllegalStateException`. Then reload the checking account with `accountRepository.findById(checkingId)` and check that the balance is still 10_000: the debit made earlier in the same call was undone with everything else.
2. **Prove the commit (TODO-01).** Save an open destination account (for example `new Account("Savings", 0, false)`), transfer 3_000 and check that it does not throw. Reload both accounts: checking must have 7_000 and the destination 3_000.
3. **A row visible in its own test (TODO-02).** In `TransactionRollbackTest`, save an `Account` with owner "Temp Rollback Check" and check that `findByOwner("Temp Rollback Check")` is present.
4. **A row that does not leak (TODO-03).** In another test, check that `findByOwner("Temp Rollback Check")` is EMPTY. Nobody deleted anything: the previous test's transaction was rolled back on its own, and this holds whichever order JUnit runs the two in.

**How you know you are done**

`mvn test` is all green. You can explain why `TransferServiceTest` needs `tearDown()` and `TransactionRollbackTest` does not, and what would change in the rollback test if you put `@Transactional` on the first class.

**Optional challenges**

- **TODO-04:** in `TransactionRollbackTest`, save an `Account` with owner "Temp Commit Check", use `TestTransaction.flagForCommit()` and `TestTransaction.end()` to force a real commit mid-test and check that the row survived. Then delete it yourself, because the automatic rollback no longer applies to it.

**Prerequisites:** the `testing-jpa-hibernate` lab (or equivalent Spring Data JPA and `@Transactional` background) and reading `Account`, `AccountRepository` and `TransferService` in `src/main/java`.

**How to run it:** clone the repository, go into `testing-concepts/database-testing-prerequisites-and-transactions` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/database-testing-prerequisites-and-transactions test`). The test methods start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020) — Chapter 10 "Testing the database", Sections 10.1-10.2, pp. 230-243 — book
- [Flyway — Database migrations](https://documentation.red-gate.com/fd) — doc
- [Spring Framework — Transaction Management](https://docs.spring.io/spring-framework/reference/data-access/transaction.html) — doc
