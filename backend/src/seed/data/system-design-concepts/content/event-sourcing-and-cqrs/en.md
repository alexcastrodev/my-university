---
version: 1.1
updatedAt: 2026-12-24
title: "Event Sourcing and CQRS"
description: "Saving what happened in place of the current state. Without a version number, five withdrawals passed together and the balance became -300. How to save events, when to use a snapshot, and why most systems do not need this."
difficulty: Advanced
readingTime: 7
tags:
  - Data Modeling
  - Event-Driven Architecture
  - CQRS
  - Audit Trail
prerequisites:
  - Relational vs. Document Data Models
related:
  - label: Read/Write Splitting and CQRS-Lite
    slug: read-write-splitting-and-cqrs-lite
  - label: The Transactional Outbox Pattern
    slug: outbox-pattern
  - label: Change Data Capture (CDC)
    slug: change-data-capture
---

## Overview

An account had 100. Five withdrawals of 80 arrived at the same time, and **all five** passed. The balance became **-300**. The events were saved correctly, one by one, and even so the result was wrong. One column with the version number solved it.

In a common system, you save the current state: `balance = 20`. In event sourcing, you save what happened: "deposited 100", "withdrew 80". The balance is the sum of the events.

I ran the tests with PostgreSQL 18.

## The Events

```sql
CREATE TABLE events (
  stream  int,
  version int,
  type    text NOT NULL,
  amount  int NOT NULL,
  PRIMARY KEY (stream, version)
);
```

A **stream** is the history of one thing, here an account. Rows are never changed or deleted. To correct an error, save a new event that corrects it.

What you gain:

- **The complete history**, without a separate audit table.
- **Answers about the past.** "How many people removed an item before buying?" can be answered even if nobody thought of it at the time.
- **The reason**, and not only the result: "canceled by the customer" says more than `active = false`.

## The Version Protects

To withdraw, you read the events, calculate the balance, decide and save. If two people do this together, both see the same balance.

With the version in the primary key, each one tries to save the next number. Only one is able to:

| 5 withdrawals of 80, balance of 100 | Passed | Final balance |
|---|---|---|
| Without a version | 5 | **-300** |
| With a version | 1 | 20 |

The other four receive the error of duplicate key. They read again, see that there is no balance and refuse.

This has a cost when many people write to the same stream. With 20 writers and 500 events, there were 1,173 conflicts. Keep the streams small: one per account, and not one for the whole bank.

## Reading the State

| Events in the stream | Time to add up |
|---|---|
| 100 | 0.3 ms |
| 10,000 | 6.8 ms |
| 1,000,000 | 679 ms |
| 1,000,000, with a snapshot every 100 | 1.6 ms |

A **snapshot** saves the state up to a version, and then you add only the rest. With hundreds of events, you do not need it.

## CQRS: Another Model for Reading

"Which accounts have more than 1,000?" would require adding up all of them. So you keep ready-made tables, updated from the events. They are called **projections**.

```mermaid
flowchart LR
    C["Withdraw 80"] --> V["Validates"]
    V --> E[("Events")]
    E --> P1["Balances"]
    E --> P2["Monthly report"]
    P1 --> Q["Screens"]
    P2 --> Q
```

Separating the model that writes from the one that reads is **CQRS**. You can use it without event sourcing, and it is much more common that way: see [Read/Write Splitting and CQRS-Lite](read-write-splitting-and-cqrs-lite).

If a projection has a bug, delete it, correct the code and process the events again. For this:

- The code must give the same result always. Do not use the current time or today's exchange rate: save these values in the event.
- **Do not send e-mails in a projection.** When processing again, all of them would be sent again.

## What Nobody Tells You at the Beginning

- **Old events stay forever.** If the format changes, the code needs to understand the old and the new one, for good.
- **Deleting personal data is difficult**, because nothing is deleted. Keep the data outside the events, or encrypt it with a key per person and delete the key: see [Data Deletion and Crypto-Shredding](data-deletion-and-crypto-shredding).
- **The projection has a delay.** The user withdraws and still sees the old balance for some moments.

## When to Use

Use it when the history **is** the business: accounts, stock, bookings with many rules. And only in that part of the system.

If you only need to know who changed what, an audit table is enough. If you only need to warn other systems, use the [outbox](outbox-pattern).

## Trade-offs

- **It gains history and gains complexity**: projections, versions of events, snapshots.
- **It is difficult to leave afterwards.** Try it in a small part first.
- **A screen that only registers and lists** gains nothing from this.

## Interview Questions

- How does the version number prevent two withdrawals from passing together?
- When do you need a snapshot?
- Why should a projection not send e-mails?
- What is the difference between event sourcing and an audit table?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 3, "Data Models and Query Languages", section "Event Sourcing and CQRS"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- Martin Fowler, ["Event Sourcing"](https://martinfowler.com/eaaDev/EventSourcing.html) (eaaDev patterns)
- Greg Young, ["CQRS Documents"](https://cqrs.files.wordpress.com/2010/11/cqrs_documents.pdf) — the original collected write-up of CQRS and its relationship to event sourcing
- [Kurrent (formerly EventStoreDB) — What is Event Sourcing?](https://www.kurrent.io/event-sourcing)
