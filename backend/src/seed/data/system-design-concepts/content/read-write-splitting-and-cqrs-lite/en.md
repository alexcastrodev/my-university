---
version: 1.1
updatedAt: 2026-12-24
title: Read/Write Splitting and CQRS-Lite
description: "Writing to the primary and reading right away from the replica did not find the row in 472 of 500 attempts. Three ways to solve it, and when a ready-made summary turns 55 ms into 0.3 ms."
difficulty: Advanced
readingTime: 6
tags:
  - Distributed Systems
  - Data Consistency
  - CQRS
  - Database Replication
  - Scalability
prerequisites:
  - CAP Theorem
  - Database replication basics
  - Eventual consistency
related:
  - The Transactional Outbox Pattern
  - PostgreSQL Quorum Voting and Connection Indirection
  - PostgreSQL Split-Brain Prevention
  - Change Data Capture (CDC)
---

## Overview

I saved a row in the primary database and looked for it immediately in the replica, on the same machine, without any load. In **472 of 500** attempts, the row was not there. The user saves, the page reloads, and what they saved disappeared.

Separating reads and writes is sending the writes to the primary and part of the reads to replicas. It helps when there are many more reads. This lesson shows the price and how to pay less.

I ran the tests with PostgreSQL 18.

## Before Creating a Replica

Follow this order, because each step is more expensive than the previous one:

1. **An index** for the slow query.
2. **A cache** for what is repeated a lot.
3. **A ready-made summary**, for queries that add up many rows.
4. **A replica.**
5. **Another type of database**, such as a search engine.

A replica copies **all** the writes. So it does not help if the problem is writing too much.

## The Delay

```mermaid
sequenceDiagram
    participant U as User
    participant P as Primary
    participant R as Replica
    U->>P: saves
    P-->>U: saved
    U->>R: reads
    R-->>U: not found
    P->>R: the copy arrives
```

The replica receives the change after the confirmation. Normally it is a few milliseconds. With a large load or a long query on the replica, it can be minutes.

| Reading right after saving | Not found |
|---|---|
| Replica on the same machine, without load | 472 of 500 |
| Replica 200 ms late | 50 of 50 |
| Waiting for the position of the log | 0 of 20 |

## Three Solutions

**1. Read from the primary what the user has just changed.** For example, for 5 seconds after a write. It is the simplest, and it solves most cases.

**2. Wait for the replica to arrive there.** After saving, ask the primary for the position. In the replica, wait until it passes:

```sql
-- on the primary, after the commit
SELECT pg_current_wal_insert_lsn();

-- on the replica, repeat until it returns true
SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn;
```

**3. Do not read.** The answer to the write already has the data. Return it and show it on the screen.

And never decide something important with a read from the replica. "Is there still stock?" needs to be asked to the primary, in the same transaction that sells.

A replica refuses writes, with `cannot execute INSERT in a read-only transaction`. In Spring, mark the reads with `@Transactional(readOnly = true)` and choose the connection by it.

## CQRS-Lite: A Model for Reading

Tables that are good for writing are not always good for reading. You can keep a second format, ready for the screen, **in the same database**. I added up 2 million sales by product:

| | Time |
|---|---|
| Adding up at each request | 55 ms |
| Reading the ready-made summary | 0.3 ms |
| Updating the summary | 56 ms |

```sql
CREATE MATERIALIZED VIEW sales_by_product AS
SELECT product_id, sum(amount) AS total, count(*) AS quantity
FROM sales GROUP BY product_id;

CREATE UNIQUE INDEX ON sales_by_product (product_id);
REFRESH MATERIALIZED VIEW CONCURRENTLY sales_by_product;
```

With `CONCURRENTLY`, whoever is reading does not wait, and the unique index is required. The summary is old until the next update: run it every minute, for example.

This is the light version of CQRS: one model for writing and another for reading, without a second system. The complete version appears in [Event Sourcing and CQRS](event-sourcing-and-cqrs).

## When a Second Database Is Worth It

When the question is of a type that yours does not answer well: text search with spelling errors, or analysis of billions of rows. Then you will need to keep the two equal, with [CDC](change-data-capture).

Using a second database only to search by key is not worth it. An index or a cache does this.

## Trade-offs

- **Replica**: more reads, and the possibility of seeing old data.
- **Ready-made summary**: a very fast read, and a time to update.
- **Each copy is one more thing** to monitor. Create an alert for the delay of the replica.

## Interview Questions

- Why can a user not find what they have just saved?
- Name two ways of solving this without waiting for the replica.
- Why does a replica not help a system that writes too much?
- When is a materialized view better than a replica?

## References

- Martin Fowler, ["CQRS"](https://martinfowler.com/bliki/CQRS.html) (bliki)
- microservices.io — [Pattern: CQRS](https://microservices.io/patterns/data/cqrs.html)
- [PostgreSQL Documentation — High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/warm-standby.html)
- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781491903063/) (O'Reilly, 2017) — Chapter 5, "Replication"
