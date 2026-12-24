---
version: 1.1
updatedAt: 2026-12-24
title: Transactions, ACID, and Isolation Levels
description: "Ten connections added 1 to the same number 500 times, inside transactions, and the result was 66. What each isolation level protects, measured in PostgreSQL and MySQL, and the simplest way to correct it."
difficulty: Intermediate
readingTime: 7
tags:
  - Databases
  - Data Consistency
  - Transactions
  - Concurrency
  - Fundamentals
prerequisites:
  - Basic SQL (SELECT/UPDATE/transactions)
  - What a race condition is
related:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: CAP Theorem
    slug: cap-theorem
  - label: Consensus and Coordination Services
    slug: consensus-and-coordination-services
---

## Overview

Ten connections added 1 to the same counter, 500 times in total. Each one inside a transaction. The expected result was 500. It was **66**, without any error.

A transaction guarantees that everything is saved or nothing is. It does **not** guarantee, by default, that two transactions together give the right result. This lesson shows what each level protects.

I ran the tests with PostgreSQL 18 and MySQL 8.4.

## ACID

- **Atomicity**: everything, or nothing.
- **Consistency**: the rules you declared, such as `UNIQUE` and `CHECK`, are always respected.
- **Isolation**: how much one transaction sees of the others. It is the subject of this lesson.
- **Durability**: after the `COMMIT`, a crash does not delete the data.

## The Lost Update

The code of the beginning read the value, added 1 in the application and saved:

| In PostgreSQL | Final value, of 500 | Repetitions |
|---|---|---|
| `read committed` (the default): read and save | **66** | 0 |
| `UPDATE ... SET v = v + 1` | 500 | 0 |
| `SELECT ... FOR UPDATE`, then save | 500 | 0 |
| `repeatable read`: read and save | 500 | 2,665 |

Two transactions read 10, both save 11, and one sum disappears.

The best solution is the simplest one: **let the database do the calculation**, with `v = v + 1`. When the calculation needs to be in the application, use `FOR UPDATE`: whoever arrives later waits.

With `repeatable read`, PostgreSQL notices the conflict and returns an error (`40001`). Your code needs to repeat the whole transaction.

**In MySQL, the same name does not protect.** With `repeatable read`, which is its default, 51 of 500 remained and there was no error at all.

## When the Rows Are Different

A rule: each shift needs at least one doctor. Ana and Bia are on duty, and both ask to leave at the same moment. Each transaction counts two, thinks "I can leave" and changes **its own** row.

```mermaid
sequenceDiagram
    participant A as Ana
    participant D as Database
    participant B as Bia
    A->>D: how many are there? 2
    B->>D: how many are there? 2
    A->>D: Ana leaves
    B->>D: Bia leaves
    Note over D: nobody on duty
```

I repeated this in 200 shifts:

| Level | Shifts without a doctor |
|---|---|
| `read committed` | 200 |
| `repeatable read` | **200** |
| `serializable` | 0, with 200 errors to repeat |

As the rows are different, there is no visible conflict. This is called *write skew*. Only `serializable` noticed.

## What Each Level Protects

In PostgreSQL:

| Problem | `read committed` | `repeatable read` | `serializable` |
|---|---|---|---|
| Seeing data not yet confirmed | protects | protects | protects |
| Two reads with different answers | no | protects | protects |
| Lost update | no | protects, with an error | protects, with an error |
| Write skew | no | **no** | protects, with an error |

## How to Choose

1. **Put the rule in the database** when it fits: `UNIQUE`, `CHECK`, `v = v + 1`. It works at any level.
2. **Lock the row** with `FOR UPDATE` when you need to read, decide and save.
3. **Use `serializable`** when the rule involves several rows. And repeat on the error `40001`.

For the shift, there is another way without `serializable`: lock one row that represents the shift before counting.

Keep transactions short. Do not call another service inside one: see [Application-Level Locks](application-level-locks-for-external-io-critical-sections).

## Trade-offs

- **A higher level** protects more, and requires code that repeats.
- **Locks do not generate errors**, and make people wait. In a different order, two transactions can block each other (*deadlock*).
- **The name of the level does not say everything.** Look at the documentation of your database.

## Interview Questions

- Why did 500 sums in transactions result in 66?
- What is the difference between `repeatable read` in PostgreSQL and in MySQL?
- Why does `repeatable read` not protect the rule of the shift?
- What does your code need to do with the error `40001`?

## References

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Chapter 8, "Transactions"
- [PostgreSQL Documentation — Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html)
- [MySQL Reference Manual — InnoDB Transaction Isolation Levels](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)
- [Jepsen — Analyses](https://jepsen.io/analyses) (isolation-level violations found in real databases under test)
