---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Understand why two correct transactions can block each other forever, how PostgreSQL gets out of it, and how to write the code so that it does not happen: **always lock in the same order**.

## Use Cases

- `ERROR: deadlock detected` appears in the log a few times a day.
- Transfers, stock and any operation that changes several rows.
- Batches that update the same rows from more than one process.

## Deep Dive

### How it happens

| Time | Transaction A | Transaction B |
|---|---|---|
| 1 | `UPDATE account ... WHERE id = 1` | |
| 2 | | `UPDATE account ... WHERE id = 2` |
| 3 | `UPDATE account ... WHERE id = 2` waits for B | |
| 4 | | `UPDATE account ... WHERE id = 1` waits for A |

Nobody will ever finish. After waiting for `deadlock_timeout` (1 second by default), PostgreSQL looks for a cycle and cancels one of the two:

```
ERROR:  deadlock detected
DETAIL:  Process 135 waits for ShareLock on transaction 786; blocked by process 139.
         Process 139 waits for ShareLock on transaction 785; blocked by process 135.
HINT:  See server log for query details.
```

The other one continues normally. The error code is `40P01`. The **server log** shows the SQL of the two, and that is where the investigation begins.

### The cost is not in the error, it is in the wait

Transfers between 20 accounts, with 16 connections, for 12 seconds:

| How the two rows are locked | Transactions per second | Deadlocks |
|---|---|---|
| in the order that the request came | **49** | 17 |
| the smallest `id` first | **27,756** | 0 |

Only 17 deadlocks, but each one keeps two rows locked for 1 second. With few accounts, everybody ends up in the queue of those who are waiting. The example is extreme on purpose: with millions of accounts, the conflict is rare, and that is why it only appears in production.

### The correction: a single order

```java
var first  = from.id() < to.id() ? from : to;
var second = from.id() < to.id() ? to : from;
repository.lock(first.id());
repository.lock(second.id());
```

Or a single trip to the database, before changing anything:

```sql
BEGIN;
SELECT id FROM account WHERE id IN (7, 3) ORDER BY id FOR UPDATE;
UPDATE account SET balance = balance - 10 WHERE id = 7;
UPDATE account SET balance = balance + 10 WHERE id = 3;
COMMIT;
```

With `ORDER BY ... FOR UPDATE`, the same test gave 23,037 per second and no deadlock.

### A single UPDATE is not enough

```sql
UPDATE account SET balance = balance + ... WHERE id IN (7, 3);
```

It was the fastest (42,618 per second), but it **still had 7 deadlocks**. An `UPDATE` does not have `ORDER BY`: each execution locks the rows in the order in which it finds them, and this order can change. For large batches, lock before with `ORDER BY`.

### Three that surprise

**Inserting also locks.** Two transactions insert the same unique values in the opposite order, `java` then `sql` and `sql` then `java`. Result: `deadlock detected ... while inserting index tuple`. Sort the list before the batch insert.

**Going from a weak lock to a strong one.** Two transactions do `SELECT ... FOR SHARE` on the same row and then both try the `UPDATE`. Each one waits for the other to release. If you are going to change it, ask for `FOR UPDATE` from the beginning.

**The order comes from the framework.** Hibernate sends the `UPDATE`s in the order in which the entities entered the session. `hibernate.order_updates=true` sorts them by key.

And one that people fear without need: inserting a child and then changing the parent, in two transactions at the same time, did **not** give a deadlock. The lock of the foreign key (`FOR KEY SHARE`) coexists with an `UPDATE` that does not touch the key.

### Even so, be ready to repeat

A deadlock is not data corruption: the cancelled transaction left nothing behind. Repeat **the whole transaction**, a few times, with a small random wait. In Spring:

```java
@Retryable(includes = CannotAcquireLockException.class, maxRetries = 3, delay = 50, jitter = 50)
@Transactional
public void transfer(...) { ... }
```

Do not make an HTTP call or send an e-mail inside it: it could be repeated.

### Following it

```sql
SELECT datname, deadlocks FROM pg_stat_database;
```

The counter only grows. Create an alert for when it accelerates. And turn on `log_lock_waits`, which records who waited more than `deadlock_timeout`, even without a deadlock.

## Trade-offs

- **Locking in order requires knowing all the rows before.** When the second depends on the first, the alternative is to accept the repetition.
- **`FOR UPDATE` creates a queue.** It avoids the deadlock, but a very disputed row continues to be served one by one.
- **Reducing `deadlock_timeout` is not a correction.** It finds the cycle faster, and spends CPU looking for a cycle in every normal wait.
- **Short transactions help more than any adjustment.** Less time with the lock, less chance of crossing.

## Documentation Links

- [PostgreSQL Documentation: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
- [PostgreSQL Documentation: Lock Management](https://www.postgresql.org/docs/18/runtime-config-locks.html) - doc
