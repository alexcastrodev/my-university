---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Two people open the same order, both edit it, and both save. Without a lock, the second save erases the first and nobody is told. There are two ways to prevent it. The **pessimistic** one assumes a conflict will happen and makes the others wait: whoever reads the row to change it holds it until the end of the transaction. The **optimistic** one assumes a conflict is rare, lets everybody work, and checks at the end whether the row changed in the meantime.

The optimistic idea was described by Kung and Robinson in 1981, with a transaction divided into a *read* phase, a *validation* phase and a *write* phase. JPA's `@Version` is a version of that idea reduced to one column. The paper also leaves two warnings that still hold: the method relies on conflicts being rare, and a transaction that loses the validation has to start over, so an unlucky one may never finish.

This concept shows both in JPA, with measurements on Spring Boot 4.2.1, Hibernate 7.4 and PostgreSQL 18.

## Use Cases

- **Edit forms**, where minutes pass between opening the screen and saving. Optimistic, because no database lock can be held during that time.
- **Balances, stock and seats** that many requests dispute at the same moment. Pessimistic, or an atomic `UPDATE`.
- **REST APIs with `ETag` and `If-Match`**, which are the same version check carried over HTTP.
- **A work queue in a table**, with several workers taking different rows (`SKIP LOCKED`).

## Deep Dive

### Optimistic: @Version

```java
@Entity
class Stock {
    @Id @GeneratedValue Long id;
    @Version int version;
    int balance;
}
```

Nothing else changes in the code. On flush, Hibernate puts the version it read in the `WHERE`:

```sql
update stock set balance=?, version=? where id=? and version=?
```

If somebody saved first, the version no longer matches, zero rows are updated and Hibernate throws. Spring translates it to `ObjectOptimisticLockingFailureException`, a subclass of `OptimisticLockingFailureException`.

### The version has to travel with the screen

A frequent mistake is to load the entity again at the time of saving and copy the form fields into it. The version just read is always the current one, so the check never fails and the other person's edit is erased.

The version has to leave with the data and come back with it:

```java
record StockForm(long id, int version, int balance) {}

@Transactional
public void update(StockForm form) {
    Stock stock = stocks.findById(form.id()).orElseThrow();
    if (stock.version != form.version()) {
        throw new OptimisticLockingFailureException("changed by someone else");
    }
    stock.balance = form.balance();
}
```

Changing `stock.version` by hand to force the comparison does not work: Hibernate ignores the value set on a managed entity. When a detached entity with an old version is passed to `merge`, the check happens by itself:

```
OptimisticLockException: Row was already updated or deleted by another transaction
```

At the web layer, answer with `409 Conflict` (or `412 Precondition Failed` when using `If-Match`), and show the current data to the user.

### Pessimistic: @Lock

```java
interface Accounts extends JpaRepository<Account, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from Account a where a.id = :id")
    Account lock(Long id);
}
```

On PostgreSQL, Hibernate generates:

```sql
select ... from account a1_0 where a1_0.id=? for no key update of a1_0
```

Other databases receive `for update`. PostgreSQL's `no key` variant blocks other writers in the same way, and still lets another transaction insert a row with a foreign key to this one.

The lock lasts until the end of the transaction. The second transaction waits at that `SELECT` and then reads the value already updated. Called outside a transaction, the method fails with `TransactionRequiredException: No active transaction`.

### What each one costs under contention

200 withdrawals of 1 on **the same row**, in 10 threads, from a balance of 1000. This is the worst case for the optimistic method:

| Strategy | Attempts | Conflicts | Final balance | Time |
|---|---|---|---|---|
| no lock | 200 | 0 reported | **978 (wrong)** | 104 ms |
| atomic `UPDATE` | 200 | 0 | 800 | 97 ms |
| pessimistic | 200 | 0 | 800 | 689 ms |
| optimistic, repeating until it succeeds | 1,911 | 1,711 | 800 | 684 ms |

Read the attempts column, and not only the time. Pessimistic and optimistic took the same time here, because each operation has a 2 ms pause and in both cases only one can win at a time. The difference is that the optimistic one did the work almost 10 times over, using connections and CPU to throw the result away. With conflicts on a different row each time, the optimistic method has no waiting and no repetition.

### Retrying

Spring Framework 7 brings `@Retryable`, enabled with `@EnableResilientMethods`:

```java
@Retryable(includes = OptimisticLockingFailureException.class, maxRetries = 20, delay = 2, jitter = 2)
@Transactional
public void take(long id) { ... }
```

The retry has to be **outside** the transaction, so that each attempt opens a new one and reads the row again. With both annotations on the same method that is what happened in the test, and the balance was right. But 20 of the 200 calls **gave up even after 20 retries**. It is the starvation Kung and Robinson described. Retry solves occasional conflict. For constant conflict, change the strategy.

Repeating automatically is right for "subtract 1". For a form edited by a person it is wrong, because it applies over data that person never saw.

### Not waiting: NOWAIT and SKIP LOCKED

The `jakarta.persistence.lock.timeout` hint controls the wait:

```java
@Lock(LockModeType.PESSIMISTIC_WRITE)
@QueryHints(@QueryHint(name = "jakarta.persistence.lock.timeout", value = "0"))   // NOWAIT
Optional<Stock> findWithLockById(Long id);
```

| Value | Added to the lock clause | Result with the row locked |
|---|---|---|
| none | nothing | waits |
| `0` | `nowait` | `could not obtain lock on row in relation "stock"` |
| `-2` (Hibernate) | `skip locked` | skips to the next free row |

With `-2`, two workers asking for "the first pending row" at the same time received rows 1 and 2. It is the base of a queue in a table.

### Bulk updates go around the version

A JPQL `update` does not load entities, and does not touch the version unless you ask:

| Command | Version |
|---|---|
| `update Stock s set s.balance = 0 where s.id = :id` | 1 to 1 |
| `update versioned Stock s set s.balance = 0 where s.id = :id` | 1 to 2 |

In the first case, someone who had the row open saves over it without any conflict. `versioned` is a Hibernate extension. In standard JPQL, increment the column by hand: `set s.version = s.version + 1`.

## Trade-offs

- **Start with the simplest that solves it.** Arithmetic on one row is an atomic `UPDATE`. Editing by people is `@Version`. Pessimistic is for when the rule needs to read, decide and write, and the dispute is frequent.
- **Pessimistic turns conflict into waiting, and can deadlock.** Two transactions that lock rows A and B in opposite orders block each other, and the database ends one of them (`ERROR: deadlock detected`). Always lock in the same order, for example by `id`:
  ```java
  accounts.lock(Math.min(from, to));
  accounts.lock(Math.max(from, to));
  ```
- **Optimistic turns conflict into an error that someone has to handle.** A `@Version` with no handling for the exception is a 500 for the user.
- **The version protects one row.** A rule that spans several ("at least one doctor on call") needs `SERIALIZABLE`, or a lock on a common row (see `transactional-propagation-isolation-and-proxy-pitfalls`).
- **A lock held while calling another system** makes everyone wait for that system. Do the external call before or after, never in the middle.

## Documentation Links

- [On Optimistic Methods for Concurrency Control (Kung and Robinson, 1981)](https://doi.org/10.1145/319566.319567) - paper
- [Spring Data JPA Reference: Locking](https://docs.spring.io/spring-data/jpa/reference/jpa/locking.html) - doc
- [Hibernate ORM User Guide: Locking](https://docs.hibernate.org/orm/7.4/userguide/html_single/#locking) - doc
- [Spring Framework Reference: Resilience Features](https://docs.spring.io/spring-framework/reference/core/resilience.html) - doc
- [PostgreSQL: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
