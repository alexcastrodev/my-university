---
version: 1.1
updatedAt: 2026-12-24
title: "Distributed Transactions and Two-Phase Commit"
description: "One transaction in two databases, with PREPARE and COMMIT PREPARED. When the coordinator disappears, the row stays locked even after restarting the database. How to find it, solve it, and what to use in its place."
difficulty: Advanced
readingTime: 6
tags:
  - Distributed Transactions
  - Two-Phase Commit
  - Consistency
  - Microservices
  - Messaging
prerequisites:
  - Transactions, ACID, and Isolation Levels
related:
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "Outbox Pattern"
    slug: outbox-pattern
  - label: "The Saga Pattern"
    slug: saga-pattern
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Message Brokers: Queues vs Logs"
    slug: message-brokers-queues-vs-logs
---

## Overview

I prepared a transaction in PostgreSQL and closed the connection. The row stayed locked. I restarted the database, and the row **continued locked**. It would stay that way for years, until somebody solved it by hand.

This is the price of two-phase commit, or 2PC. It allows confirming together a transaction that is in two databases: either both save, or neither does.

I ran the tests with two PostgreSQL 18.

## How It Works

Sending `COMMIT` to both is not enough. The first can accept and the second can go down, and there is no way of undoing the first. So there are two phases:

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant A as Database A
    participant B as Database B
    C->>A: prepare
    C->>B: prepare
    A-->>C: ready
    B-->>C: ready
    Note over C: writes the decision
    C->>A: confirm
    C->>B: confirm
```

1. **Prepare**: each database saves everything on disk and promises that it can confirm. After this it cannot change its mind.
2. **Confirm**: the coordinator writes the decision and warns everybody. If one of them does not answer, it insists until it does.

In PostgreSQL:

```sql
BEGIN;
UPDATE accounts SET balance = balance - 10 WHERE id = 1;
PREPARE TRANSACTION 'transfer-81';

COMMIT PREPARED 'transfer-81';
```

It comes turned off. To use it, `max_prepared_transactions` needs to be greater than zero.

## When the Coordinator Disappears

Between the two phases, the database is waiting. It cannot confirm, because the other may have refused. It cannot undo, because the other may have confirmed.

| What I tested, with a forgotten transaction | Result |
|---|---|
| Another update on the same row | waits, until the time limit |
| Reading the row | works, with the old value |
| Restarting the database | the transaction is still there |
| `VACUUM` after 801 updates in the table | removed **0** dead rows |

The last line is the least known. While it exists, the database cannot clean **any** table of what died after it, and everything grows. After undoing it, `VACUUM` removed the 802.

To find and solve:

```sql
SELECT gid, prepared, database FROM pg_prepared_xacts;

ROLLBACK PREPARED 'transfer-81';
```

Before doing this, look at what the coordinator decided. If the other database confirmed, undoing here leaves the two different. Create an alert for transactions prepared more than some minutes ago.

## The Cost

| | Half of the transactions took up to |
|---|---|
| One database | 0.3 ms |
| Two databases, with 2PC | 0.7 ms |

This was on the same machine. Between data centers, each phase costs a trip through the network, with the rows locked during that time.

## Where It Works Well

**Inside a distributed database**, such as Spanner, CockroachDB and YugabyteDB. They use 2PC between their parts, but the coordinator has copies. If one machine goes down, another continues with the same decision. The problem of this lesson practically disappears.

**Between different systems** (XA, in Java), it is rare today. Kafka and most HTTP services do not participate, and one system that is down stops all the others.

## What to Use in Its Place

| Situation | Use |
|---|---|
| Save to the database and send a message | [outbox](outbox-pattern) |
| Several services, each with its database | [saga](saga-pattern) |
| Everything in the same database | a normal transaction |

The best solution is usually to keep together the data that needs to change together.

## Trade-offs

- **2PC guarantees all or nothing**, and in exchange stops when one participant stops.
- **Saga and outbox do not stop**, but for some time others see the operation halfway.
- **Do not turn on `max_prepared_transactions`** if nobody uses it. That way nobody creates a forgotten transaction by accident.

## Interview Questions

- Why can a prepared database not decide by itself to undo?
- What happens to `VACUUM` with a forgotten prepared transaction?
- Why does 2PC work well inside CockroachDB and badly between two companies?
- What do you use to save an order and send a message without 2PC?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 8, "Transactions", sections "Distributed Transactions" and "Exactly-Once Message Processing Revisited"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Jim Gray and Leslie Lamport — "Consensus on Transaction Commit" (ACM Transactions on Database Systems, 2006)](https://www.microsoft.com/en-us/research/publication/consensus-on-transaction-commit/)
- [Chris Richardson — "Pattern: Saga" (microservices.io)](https://microservices.io/patterns/data/saga.html)
- [Chris Richardson — "Pattern: Transactional outbox" (microservices.io)](https://microservices.io/patterns/data/transactional-outbox.html)
- [Oracle Java EE Tutorial — "Transactions in Java EE Applications"](https://docs.oracle.com/javaee/7/tutorial/transactions001.htm)
- [Google Cloud Spanner Documentation — "Transactions overview"](https://cloud.google.com/spanner/docs/transactions)
- [Google Cloud Spanner Whitepaper — "Life of Spanner Reads and Writes"](https://cloud.google.com/spanner/docs/whitepapers/life-of-reads-and-writes)
- [CockroachDB Docs — "Transaction Layer"](https://www.cockroachlabs.com/docs/stable/architecture/transaction-layer)
- [YugabyteDB Docs — "DocDB transactions layer"](https://docs.yugabyte.com/stable/architecture/transactions/)
