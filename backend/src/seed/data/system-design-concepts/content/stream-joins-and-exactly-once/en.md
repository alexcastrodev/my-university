---
version: 1.1
updatedAt: 2026-12-24
title: "Stream Joins and Exactly-Once Processing"
description: "A Kafka processor crashed twice. Confirming before, 40 messages of 600 disappeared. Confirming after, 40 were repeated. With a transaction, none, but only for those who read in the right way. And how to join a sale with the price of that moment."
difficulty: Advanced
readingTime: 6
tags:
  - Stream Processing
  - Fault Tolerance
  - Event-Driven Architecture
  - Distributed Systems
prerequisites:
  - Stream Processing: Time and Windows
related:
  - label: "Message Brokers: Queues vs Logs"
    slug: message-brokers-queues-vs-logs
  - label: "Change Data Capture"
    slug: change-data-capture
  - label: "Distributed Transactions and Two-Phase Commit"
    slug: distributed-transactions-and-two-phase-commit
  - label: "Stream Processing: Time and Windows"
    slug: stream-processing-time-and-windows
---

## Overview

A program reads messages from Kafka, transforms them and writes to another topic. I made it crash twice in the middle of 600 messages. Depending on **when** it confirmed the reading, 40 messages disappeared or 40 were repeated.

This lesson shows how to get "exactly once", what this name hides, and how to join data that keeps arriving.

I ran the tests with Kafka 4.3 and `kafkajs`, in groups of 20 messages.

## When to Confirm

The program does two things: write the result and confirm the reading. The crash can happen between the two.

```mermaid
flowchart LR
    R["Reads 20"] --> A{"What comes first?"}
    A -->|"confirm"| B["crash: 20 lost"]
    A -->|"write"| C["crash: 20 repeated"]
    A -->|"both in a transaction"| D["crash: goes back, and does it again"]
```

| 600 messages, 2 crashes | Lost | Repeated |
|---|---|---|
| Confirm before | **40** | 0 |
| Confirm after | 0 | **40** |
| Kafka transaction, reader `read_committed` | 0 | 0 |
| Kafka transaction, common reader | 0 | **40** |

See the last line. The transaction was the same. But the default of the reader is `read_uncommitted`, which also delivers what was canceled. **Configure `isolation.level=read_committed` in whoever reads.** Without it, the transaction does not help.

In Kafka Streams, one line does everything on the processing side: `processing.guarantee=exactly_once_v2`.

## What "Exactly Once" Does Not Cover

The transaction is valid **inside Kafka**. If the program sends an e-mail or charges a card, a repetition repeats the effect.

The message is always processed again after a failure. What can be guaranteed is that the **effect** happens once. When the destination is your database, save the result and the identifier of the message in the same transaction:

```sql
CREATE TABLE processed (event_id uuid PRIMARY KEY);
```

If the identifier is already there, ignore the message. This works with any queue, without Kafka transactions. For external services, send an [idempotency key](idempotency).

## Joining Streams

| Join | Example | What it needs to keep |
|---|---|---|
| Stream with stream | search and click, up to 10 minutes later | the two, for the duration of the window |
| Stream with table | sale and customer data | a copy of the table, updated |
| Table with table | posts and followers | the two whole ones |

In the first, define the time limit. Without it, the memory grows forever, waiting for clicks that will not come.

In the second, do not consult the database for each message: it is slow, and overloads it. Keep a local copy, updated by [CDC](change-data-capture).

## The Price of Today in Yesterday's Sale

The copy of the table has the **current** value. If you process old sales again, the sum changes:

| Four sales, the price went from 10 to 12 in the middle | Total |
|---|---|
| Price of the moment of the sale | **44** |
| Price of today | 48 |

Nobody receives an error, and the invoice of last month no longer matches. Two solutions:

1. **Write the price in the sale**, when it happens. It is the simplest.
2. **Keep the validity** of each price, and join by the date of the sale:

```sql
SELECT s.*, p.price
FROM sales s
JOIN prices p ON p.product_id = s.product_id
  AND s.sold_at >= p.valid_from
  AND s.sold_at <  p.valid_to;
```

## Trade-offs

- **Confirming after**, with a repetition that causes no effect, is the most common choice, and the simplest.
- **The Kafka transaction** solves from Kafka to Kafka, and adds delay: whoever reads waits for the confirmation.
- **Keeping state** to join requires memory, disk and a plan to recover it.

## Interview Questions

- What happens if the program crashes between confirming and writing?
- Why were there repetitions even with a transaction?
- How do you guarantee one single effect in your database?
- Why does joining with the current price change the total of old sales?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 12, "Stream Processing", sections "Stream Joins" and "Fault Tolerance"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Apache Flink Documentation — "Stateful Stream Processing"](https://nightlies.apache.org/flink/flink-docs-master/docs/concepts/stateful-stream-processing/)
- [Paris Carbone, Gyula Fóra, Stephan Ewen, Seif Haridi, and Kostas Tzoumas — "Lightweight Asynchronous Snapshots for Distributed Dataflows"](https://arxiv.org/abs/1506.08603)
- [Neha Narkhede and Guozhang Wang — "Exactly-Once Semantics Are Possible: Here's How Kafka Does It"](https://www.confluent.io/blog/exactly-once-semantics-are-possible-heres-how-apache-kafka-does-it/)
- [Apurva Mehta — "Transactions in Apache Kafka"](https://www.confluent.io/blog/transactions-apache-kafka/)
- [Jay Kreps — "Why Local State Is a Fundamental Primitive in Stream Processing"](https://www.oreilly.com/content/why-local-state-is-a-fundamental-primitive-in-stream-processing/)
