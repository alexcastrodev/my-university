---
version: 1.1
updatedAt: 2026-12-24
title: "Dataflow Patterns: Databases, Services, and Events"
description: "Ten services in a chain, each with 99.9%, are out for 87 hours per year. Database, call or event: three ways of passing data between programs, and which one to use in each case."
difficulty: Intermediate
readingTime: 5
tags:
  - API Design
  - Event-Driven Architecture
  - Distributed Systems
  - Data Modeling
prerequisites:
  - Data Encoding Formats and Schema Evolution
related:
  - label: Data Encoding Formats and Schema Evolution
    slug: data-encoding-formats-and-schema-evolution
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
---

## Overview

A service with 99.9% availability is out for 9 hours per year. Put ten in a chain, each one calling the next, and the whole is out for **87 hours**. No service got worse. It is the way of connecting them.

Data passes from one program to another in three ways: through a **database**, through a **call** or through an **event**. This lesson compares the three.

The availability numbers are calculated, supposing independent failures.

## The Three Ways

```mermaid
flowchart TB
    subgraph S3["Event: many, later"]
        A3["Order"] --> E["Queue or log"]
        E --> B3["E-mail"]
        E --> C3["Stock"]
    end
    subgraph S2["Call: one, now"]
        A2["Order"] -->|"waits"| B2["Payment"]
    end
    subgraph S1["Database: later, whoever reads"]
        A1["Writer"] --> D[("Table")] --> B1["Reader"]
    end
```

| | Database | Call | Event |
|---|---|---|---|
| Do the two need to be running? | no | **yes** | no |
| Is there an answer? | no | yes, now | no |
| Does the sender know who receives? | no | yes | no |
| Main problem | everybody depends on the tables | failure passes from one to another | more difficult to follow |

## Through the Database

The simplest: one program writes, another reads later. Excellent **inside** the same application.

Between teams, it is a trap. The tables become a contract that nobody signed: changing a column breaks another team's program. If you need to share, offer a view or a separate table, and keep the original free to change.

Old data also stays there for years. The code of today needs to read what the code of 2021 wrote: see [Data Encoding Formats](data-encoding-formats-and-schema-evolution).

## Through a Call

You ask and wait for the answer (REST, gRPC). It is right when you need the result **to continue**: "was the card accepted?".

The call looks like a common function, and it is not:

- It can take 1 ms or 10 seconds.
- It can fail without you knowing if it was executed: see [Partial Failures](distributed-systems-partial-failures).
- If the other is out, you are out as well.

| Services in a chain, 99.9% each | Total availability | Out per year |
|---|---|---|
| 1 | 99.9% | 9 hours |
| 5 | 99.5% | 44 hours |
| 10 | 99.0% | **87 hours** |

So every call needs a time limit, and a plan for when it fails. And the chain should be short: one service calling three at the same time is better than four in line, although it still depends on all of them.

## Through an Event

"The order was created." Whoever is interested receives it later, through a queue or a log. If the e-mail service is out, the message waits. Adding a new interested party does not change who sends.

What it costs:

- **The result arrives later.** The screen needs to say "processing".
- **It can arrive repeated**: the receiver needs to deal with it. See [Idempotency](idempotency).
- **Following an order** through five services requires a tracing identifier.
- **Saving in the database and sending the event** are two steps, and one can fail: see [Outbox](outbox-pattern).

An event says what **happened** (`OrderCreated`), and not what to do (`SendEmail`). With an order, the sender goes back to knowing the receiver.

## Choosing

1. Is it the same application? **Database**, or a common function call.
2. Do I need the answer to continue? **Call**.
3. Everything else: **event**.

In a purchase, charging the card is a call. The e-mail, the stock report and the loyalty points are events. Then, with the e-mail service out, the store continues to sell.

## Trade-offs

- **Database**: simple, and joins those who share it.
- **Call**: immediate answer, and the failure of one becomes the failure of all.
- **Event**: independent services, and a result that arrives later.

## Interview Questions

- Why do ten services with 99.9% give 99.0%?
- When is a call better than an event?
- What is the danger of two teams using the same table?
- What is the difference between `OrderCreated` and `SendEmail`?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 5, "Encoding and Evolution", section "Modes of Dataflow"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Temporal Documentation — Understanding Temporal: Durable Execution](https://docs.temporal.io/evaluate/understanding-temporal)
- [AWS Documentation — What is AWS Step Functions?](https://docs.aws.amazon.com/step-functions/latest/dg/welcome.html)
- [Brandur Leach (Stripe) — Designing Robust and Predictable APIs with Idempotency](https://stripe.com/blog/idempotency)
