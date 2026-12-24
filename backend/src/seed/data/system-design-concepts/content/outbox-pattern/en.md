---
version: 1.1
updatedAt: 2026-12-24
title: The Transactional Outbox Pattern
description: "How to write to the database and send a message without losing either. A common way of reading the table lost 873 of 2,000 events. Order, several readers, and a version that lost nothing."
difficulty: Intermediate
readingTime: 7
tags:
  - Distributed Systems
  - Messaging
  - Data Consistency
  - Event-Driven Architecture
  - Microservices
prerequisites:
  - Database transactions (ACID)
  - Message queues / brokers basics
  - Eventual consistency
related:
  - label: "Change Data Capture (CDC)"
    slug: change-data-capture
  - label: "The Saga Pattern"
    slug: saga-pattern
  - label: "Event Sourcing and CQRS"
    slug: event-sourcing-and-cqrs
  - label: "Distributed Transactions and Two-Phase Commit"
    slug: distributed-transactions-and-two-phase-commit
---

## Overview

The outbox pattern exists so that no event is lost. Even so, a common way of implementing it lost **873 of 2,000** events in my test, without any error. This lesson shows the pattern, this trap and a version that lost none.

The problem it solves: when saving an order, you need to write to the database **and** send a message. They are two systems. If the application goes down between the two, one happened and the other did not.

I ran everything with PostgreSQL 18.

## The Problem

```java
@Transactional
void placeOrder(Order order) {
    orders.save(order);
    kafka.send("orders", new OrderCreated(order.getId()));
}
```

`@Transactional` does not include Kafka. The transaction is only confirmed when the method ends, and the message leaves before that:

- If the confirmation fails, the others received an order that **does not exist**.
- If you send after confirming and the application goes down in the middle, the order exists and **nobody knows**.

## The Solution

Save the message in a table of the same database, in the same transaction. Both are saved, or neither is. Another process reads the table and sends.

```mermaid
flowchart LR
    A["Application"] -->|"one transaction"| D[("orders + outbox")]
    D --> R["Reader"]
    R --> K["Broker"]
```

```sql
CREATE TABLE outbox (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aggregate  text NOT NULL,
  type       text NOT NULL,
  payload    jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

## The Trap: Keeping the Last Id

It seems natural to keep the last `id` read and look for the larger ones:

```sql
SELECT * FROM outbox WHERE id > $1 ORDER BY id;
```

The `id` is given when the row is inserted, and the row appears only when the transaction is confirmed. Transaction A takes 10 and is slow. B takes 11 and confirms. The reader sees 11 and keeps that number. When 10 appears, nobody looks for it any more.

With 20 transactions at the same time and 2,000 events, **873 were never sent**.

The solution is to not keep a position. Read what is in the table, send, and delete what was sent:

```sql
BEGIN;
SELECT pg_try_advisory_xact_lock(42);
SELECT * FROM outbox ORDER BY id LIMIT 100;
-- send, and wait for the confirmation of the broker
DELETE FROM outbox WHERE id = ANY($1);
COMMIT;
```

If the lock returns `false`, another reader is working: wait and try again.

## Several Readers

I put 4 readers at the same time, with 2,000 events:

| How | Sent | Out of order in the same order |
|---|---|---|
| Without a lock | 8,000: each one sent 4 times | 0 |
| `FOR UPDATE SKIP LOCKED` | 2,000 | **48** |
| One at a time, with the lock above | 2,000 | 0 |

`SKIP LOCKED` divides the work and is faster, but it breaks the order: "canceled" can arrive before "paid". Use it when the order does not matter. If it matters, one active reader is enough for most systems, and the others stay in reserve.

## Order by `id`, and Not by Date

In PostgreSQL, `now()` is the time when the transaction **started**. A transaction started first, waited, and canceled an order that another one had just paid:

| Order by | Result |
|---|---|
| `created_at` | canceled, paid: **wrong** |
| `id` | paid, canceled: right |

For this to work, change the row of the order first, and insert the event after. The lock on the row puts the two transactions in line.

## It Can Send Twice

If the reader goes down after sending and before deleting, it sends again. It is the price of never losing. So the consumer must be [idempotent](idempotency): send the `id` with the message, and ignore repeated ones.

## Sending Faster

Looking at the table every second gives up to 1 second of delay. With `LISTEN` and `NOTIFY`, the notice arrived in 0.6 ms. Keep the periodic reading too, because a notice is lost if the reader is disconnected.

The other way is to read the database log with a tool such as Debezium: see [Change Data Capture](change-data-capture). It is faster and has one more system to take care of.

## Trade-offs

- **One more table**, which needs to be small. Deleting after sending solves it.
- **There is a delay** between the order and the message.
- **For few events and one database**, it is the simplest solution that does not lose data.

## Interview Questions

- Why does `@Transactional` not protect a message sent to Kafka?
- How can reading by `id > last` lose events?
- What does `SKIP LOCKED` do with the order of the events?
- Why does the consumer need to accept repeated messages?

## References

- Chris Richardson, *Microservices Patterns* (Manning, 2018) — Chapter 3, "Interprocess communication in a microservice architecture" / transactional messaging.
- [microservices.io — Pattern: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- Gunnar Morling, ["Reliable Microservices Data Exchange With the Outbox Pattern"](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/) (Debezium blog, 2019)
- [Debezium Documentation — Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html)
