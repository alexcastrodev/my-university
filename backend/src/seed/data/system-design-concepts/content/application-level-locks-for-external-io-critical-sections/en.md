---
version: 1.1
updatedAt: 2026-12-24
title: "Application-Level Locks for External-I/O Critical Sections"
description: "One transaction open during a call of 1 second made another user wait 41 seconds. How to use a row with a deadline as a lock, and the error of releasing a lock that already belongs to someone else."
difficulty: Intermediate
readingTime: 5
tags:
  - Distributed Systems
  - Concurrency
  - Data Consistency
  - Databases
  - Reliability
prerequisites:
  - Transactions, ACID, and Isolation Levels
  - Optimistic vs pessimistic locking basics
related:
  - label: "Distributed Transactions and Two-Phase Commit"
    slug: distributed-transactions-and-two-phase-commit
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
---

## Overview

A user clicked 50 times on a button that calls a payment service, which takes 1 second. The code locked the user's row and made the call inside the transaction. **Another** user, who only wanted to open a page, waited **41 seconds**.

This lesson shows why, and a lock that does not hold the database during the call.

I ran the tests with PostgreSQL 18 and a pool of 10 connections.

## The Problem

```java
@Transactional
public void changePlan(long userId) {
    var user = users.findByIdForUpdate(userId);
    payments.charge(user);
    user.setPlan("pro");
}
```

It is correct about not charging twice at the same time. But the transaction holds a connection during the whole call. The 50 requests wait in line for the same row, 10 of them with a connection in hand. There are no connections left for the rest of the site.

## The Lock Is a Row With a Deadline

Mark in the row that somebody is working, and **finish the transaction**. Only then make the call:

```sql
UPDATE users
SET locked_at = now(), lock_owner = gen_random_uuid()
WHERE id = 7
  AND (locked_at IS NULL OR locked_at < now() - interval '1 minute')
RETURNING lock_owner;
```

If it returned a row, the lock is yours: keep the `lock_owner`. If it returned nothing, somebody is working: answer `409`.

```mermaid
sequenceDiagram
    participant A as Request A
    participant B as Request B
    participant D as Database
    participant P as Payment
    A->>D: takes the lock
    D-->>A: ok
    B->>D: takes the lock
    D-->>B: no: 409
    A->>P: charges (1 s)
    A->>D: saves and releases
```

| With 50 clicks together | In the transaction | Row with a deadline |
|---|---|---|
| Calls to the payment service | 50, one at a time | 1 |
| Answered `409` | 0 | 49 |
| Another user waited up to | **41 s** | less than 1 ms |

## Why the Deadline

If the server dies in the middle, nobody releases the lock. After 1 minute, another request can take it.

The deadline must be longer than the worst case of the call, with all the attempts. For this, put a time limit on the call: without it, there is no worst case.

## Release Only What Is Yours

This is the error that I see most, and it was in the previous version of this lesson. The code released the lock without checking whose it was:

1. A takes the lock and is slower than the deadline.
2. B takes the lock, because the deadline passed.
3. A finishes and releases. The lock was **B's**.
4. C enters, with B still working.

I reproduced the four steps. The correction is one condition:

```sql
UPDATE users SET locked_at = NULL
WHERE id = 7 AND lock_owner = $1;
```

| Release | C, with B still working |
|---|---|
| Without checking the owner | entered |
| Checking the owner | was refused |

## It Does Not Prevent Everything

In step 2, A and B worked **together**. The deadline allows this. So the lock avoids repeated work, and is not a guarantee.

For payments, send an [idempotency key](idempotency) to the service as well. Then, even if two calls pass, the charge is one.

## Other Options

| Option | When |
|---|---|
| `SELECT ... FOR UPDATE` | the work is only in the database, and quick |
| Version column (`@Version`) | avoid one person overwriting another. It does not avoid the double call |
| `pg_advisory_lock` | it holds a connection during the whole time: same problem |
| Queue with one consumer per user | the work can happen later |
| Redis, etcd | several databases, or none: see [Consensus](consensus-and-coordination-services) |

## Trade-offs

- **It uses what you already have**: one column, without another system.
- **Everybody needs to respect it.** A code that ignores the column changes the row normally.
- **After a crash**, the user waits for the end of the deadline.

## Interview Questions

- Why can a transaction with an external call stop the whole site?
- Why does the lock need a deadline, and how do you choose it?
- What happens if the code releases the lock without checking the owner?
- Why do you still need an idempotency key?

## References

- [PostgreSQL Documentation — Advisory Locks](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS)
- Martin Kleppmann, *Designing Data-Intensive Applications* (O'Reilly) — Chapter 8, "The Trouble with Distributed Systems" (clocks, timeouts, and why lease durations are fundamentally a guess).
- Martin Kleppmann — ["How to do distributed locking"](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) — a critique of Redlock that explains why *any* lease-based lock, database-backed or Redis-backed, only provides an efficiency guarantee, not a correctness one, unless paired with fencing tokens.
- [db-scheduler — Task locking model](https://github.com/kagkarlsson/db-scheduler) — a JDBC job scheduler that uses the same claim-row-with-timestamp technique to let multiple instances safely pick up scheduled tasks.
