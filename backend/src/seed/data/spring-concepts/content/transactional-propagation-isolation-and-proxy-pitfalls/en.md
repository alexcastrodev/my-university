---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

`@Transactional` looks like a switch: put it on a method and the method becomes all or nothing. It is really a set of decisions with defaults. When does an exception cause a rollback? What happens when one transactional method calls another? What can this transaction see of the others running at the same time? The defaults are reasonable, and each has a case where it silently does something other than what the reader expects.

The last question is the oldest. In 1995 Berenson, Bernstein, Gray, Melton and the O'Neils showed that the isolation levels of the SQL standard were defined ambiguously, and that they left out anomalies that real databases allow. They named two that matter in every web application: **lost update** and **write skew**. This concept reproduces both with Spring Boot 4.2.1, Hibernate 7.4 and PostgreSQL 18, together with the rollback and propagation rules. Every result shown came from running the code.

## Use Cases

- **Deciding where the transaction starts and ends**, usually in the service method that represents one business operation.
- **Keeping an audit record** even when the audited operation fails.
- **Explaining an `UnexpectedRollbackException`** thrown by a method that caught every exception.
- **Protecting a counter, a balance or a stock level** that several requests change at once.
- **Finding out why a `@Transactional` method ran without a transaction.**

## Deep Dive

### First check that there is a transaction

`@Transactional` is applied by a proxy (see `spring-aop-proxies-aspects-and-self-invocation`), so a call through `this` skips it:

```java
@Transactional
public String inner() {
    return "transaction active: " + TransactionSynchronizationManager.isActualTransactionActive();
}
public String outer() { return this.inner(); }
```

```
inner called from outside => transaction active: true
inner called through this => transaction active: false
```

Nothing fails. Each repository call still opens its own small transaction, and the operation is no longer atomic. The fix is to move the method to another bean, or to use `TransactionTemplate`. During development, `logging.level.org.springframework.transaction.interceptor=TRACE` shows each transaction being opened and closed.

### Checked exceptions commit

| Method throws | Row saved? |
|---|---|
| `IllegalStateException` (unchecked) | no |
| `IOException` (checked) | **yes** |
| `IOException` with `rollbackFor = Exception.class` | no |

By default Spring rolls back on `RuntimeException` and `Error`, and commits on a checked exception. The rule comes from EJB, where a checked exception was a business outcome. The Spring reference now advises changing the default for the whole application, unless you rely on that convention:

```java
@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)
```

An exception you catch inside the method and do not rethrow is not seen by the proxy, so the transaction commits.

### Propagation: joining or being independent

With the default, `REQUIRED`, an inner transactional method **joins** the transaction that already exists. There are two logical scopes and one physical transaction, and the inner one can condemn it:

```java
@Transactional
public void placeOrder(Order order) {
    orders.save(order);
    try {
        loyalty.addPoints(order);      // @Transactional, throws IllegalStateException
    } catch (IllegalStateException e) {
        log.warn("no points this time", e);
    }
}
```

The author wants the order to survive. The result:

```
UnexpectedRollbackException: Transaction silently rolled back because it has been marked as rollback-only
row saved: false
```

When the exception crossed the `loyalty` proxy, the shared transaction was marked rollback-only. Catching it afterwards does not remove the mark, and the commit fails.

With `REQUIRES_NEW`, the inner method suspends the outer transaction and opens another one, with its own commit:

| Scenario | Result |
|---|---|
| inner `REQUIRES_NEW` fails, outer catches | outer row saved |
| inner `REQUIRES_NEW` audit commits, outer fails | audit saved, business row rolled back |

The price is a **second connection** while the first stays open. With a pool of 2 connections and 2 concurrent requests, each held one and waited for another:

```
CannotCreateTransactionException: HikariPool-1 - Connection is not available,
request timed out after 3005ms (total=2, active=2, idle=0, waiting=0)
```

Both failed. The Spring reference asks for a pool larger than the number of concurrent threads by at least 1. When the inner work only has to happen after the commit, a `@TransactionalEventListener` avoids the problem (see `spring-application-events`).

The other values are rarer: `MANDATORY` fails if there is no transaction, `NOT_SUPPORTED` suspends it, `NESTED` uses a savepoint, `SUPPORTS` accepts either, and `NEVER` fails if there is one.

### Isolation: the lost update

The 1995 paper calls it P4: a transaction reads a value, another one updates it, and the first writes back a result computed from the old value. In code it looks harmless:

```java
@Transactional
public void withdraw(long id) {
    Account account = accounts.findById(id).get();
    account.balance = account.balance - 1;
}
```

200 withdrawals of 1, in 10 threads, from a balance of 1000:

| Strategy | Succeeded | Failed | Final balance | Expected |
|---|---|---|---|---|
| `READ COMMITTED` (PostgreSQL default) | 200 | 0 | **978** | 800 |
| `REPEATABLE_READ` | 21 | 179 | 979 | 979 |
| `READ COMMITTED` with an atomic `UPDATE` | 200 | 0 | 800 | 800 |

In the first row, 178 withdrawals disappeared with no error at all. **Having a transaction did not help**, because the transaction guarantees all or nothing, and not that nobody changed the row between your read and your write.

In the second, PostgreSQL refuses the write on top of a changed row:

```
CannotAcquireLockException: ERROR: could not serialize access due to concurrent update
```

The data is right, and the application has to retry the failed operations.

The third is usually the best answer for a counter, because the database does the read and the write in one statement:

```java
@Modifying
@Query("update Account a set a.balance = a.balance - 1 where a.id = :id and a.balance >= 1")
int take(Long id);   // 0 means insufficient balance
```

When the rule does not fit in one `UPDATE`, use a lock (see `jpa-optimistic-and-pessimistic-locking`).

### Isolation: the write skew

Two doctors are on call and at least one must stay. Each transaction counts the doctors, sees 2 and removes **its own** row. They write to different rows, so there is no conflict on any row to detect:

| Level | Alice | Bob | On call at the end |
|---|---|---|---|
| `REPEATABLE_READ` | left | left | **0** |
| `SERIALIZABLE` | left | error | 1 |

```
ERROR: could not serialize access due to read/write dependencies among transactions
```

In PostgreSQL, `REPEATABLE READ` is snapshot isolation, and the 1995 paper showed that snapshot isolation allows write skew. `SERIALIZABLE` detects it through the dependencies between reads and writes, the technique described by Ports and Grittner in 2012. The isolation level names do not mean the same thing in every database, so test on the one you use.

```java
@Transactional(isolation = Isolation.SERIALIZABLE)
public void leaveShift(String doctor) { ... }
```

`isolation` only takes effect when the method **opens** the transaction. If it joins an existing one, the value is ignored by default.

### readOnly

With `@Transactional(readOnly = true)`, an entity was loaded and had its balance changed from 100 to 1. The balance in the database stayed 100, with no error: Hibernate does not flush in this mode. It is useful for queries, because it skips dirty checking. It is not an access control.

## Trade-offs

- **Short transactions.** The connection and the locks are held until the end of the method. An HTTP call inside it ties the pool to the speed of another system:
  ```java
  @Transactional
  void pay(Order o) { orders.save(o); gateway.charge(o); }   // connection held during charge
  ```
- **`REQUIRES_NEW` isolates the failure and spends another connection.** Use it for a record that must survive, and not as a way to silence an `UnexpectedRollbackException`.
- **A stronger level trades wrong data for errors.** `REPEATABLE_READ` and `SERIALIZABLE` are only complete with a retry, and the retry must run the whole transaction again. With 200 operations on the same row, 179 failed on the first attempt.
- **Raise the level per operation.** Most methods are fine with the default. The ones that read, decide and write are the ones that need attention.
- **Tests can hide everything.** A `@Transactional` test opens the transaction itself, so the method under test joins it. A missing annotation, a self-invocation and a wrong rollback rule all go unnoticed.

## Documentation Links

- [A Critique of ANSI SQL Isolation Levels (Berenson et al., 1995)](https://doi.org/10.1145/568271.223785) - paper
- [Serializable Snapshot Isolation in PostgreSQL (Ports and Grittner, 2012)](https://doi.org/10.14778/2367502.2367523) - paper
- [Spring Framework Reference: Transaction Propagation](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html) - doc
- [Spring Framework Reference: Using @Transactional](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html) - doc
- [Spring Framework Reference: Rolling Back a Declarative Transaction](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html) - doc
- [PostgreSQL: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) - doc
