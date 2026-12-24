---
version: 1.1
updatedAt: 2026-12-24
title: Change Data Capture (CDC)
description: "Reading the database log to copy changes to other systems. Looking for changes by date saw 90 of 310, and the log saw all. The danger: a forgotten slot kept 980 MB of files on the disk."
difficulty: Intermediate
readingTime: 6
tags:
  - Distributed Systems
  - Data Consistency
  - Event-Driven Architecture
  - Streaming
  - Replication
prerequisites:
  - Database replication basics
  - Message queues / brokers basics
  - The Transactional Outbox Pattern
related:
  - label: The Transactional Outbox Pattern
    slug: outbox-pattern
  - Event Sourcing
  - label: Read/Write Splitting and CQRS-Lite
    slug: read-write-splitting-and-cqrs-lite
  - Log Compaction
---

## Overview

I changed 100 products three times and deleted 10. A query by the column `updated_at` saw **90** of the 310 changes. The database log saw **all**. Change Data Capture, or CDC, is using this log to tell other systems what changed.

It serves to keep a search index, a cache or a data warehouse up to date, without changing the application.

I ran the tests with PostgreSQL 18.

## Why Not Search by Date

| | Query by `updated_at` | Database log |
|---|---|---|
| Changes seen | 90: only the last state of each row | 300 |
| Deletions seen | 0 | 10 |

A deleted row is not in the table any more, so no query finds it. The intermediate states disappear too. And a transaction that started before and finished after your query can be forgotten.

If you need only the current state, and mark deletions with a column in place of deleting, the query by date can be enough. It is much simpler.

## How It Works

Every database writes the changes to a log before anything else. It uses this to recover from a crash and to feed replicas. CDC reads the same log.

```mermaid
flowchart LR
    A["Application"] --> D[("Database")]
    D -->|"log"| C["Debezium"]
    C --> K["Kafka"]
    K --> S["Search"]
    K --> H["Cache"]
```

The changes arrive in the order of confirmation. The application does not know that this exists.

The log does not have the whole history. So the tool first copies the whole table, and then follows the changes.

In PostgreSQL, the reader needs a **replication slot**. It keeps the position where the reader stopped:

```sql
SELECT pg_create_logical_replication_slot('search', 'pgoutput');
```

This requires `wal_level = logical` and a restart.

## The Danger: The Forgotten Slot

The database does not delete the log while the slot needs it. If the reader stops, the files accumulate. I left a slot without a reader and made insertions:

| | Log kept for the slot |
|---|---|
| Before | 75 kB |
| After | 980 MB |

By default there is **no limit**: the disk fills, and the database stops. It is the most common accident with CDC. Two protections:

```sql
ALTER SYSTEM SET max_slot_wal_keep_size = '20GB';

SELECT slot_name, active, wal_status,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS kept
FROM pg_replication_slots;
```

With the limit, the database is saved and the slot is lost: the reader will need to copy everything again. Monitor the second query with an alert, and delete a slot that is not used any more with `pg_drop_replication_slot`.

## What Comes Inside

Two surprises in the content of the event:

- **A deletion brings only the primary key.** The other columns are not there.
- **A large text that did not change does not come.** In its place comes a mark, `unchanged-toast-datum`. If your code writes this in the search index, it damages the data.

`ALTER TABLE products REPLICA IDENTITY FULL` makes the old row come complete. The cost: an update of one number occupied 6,693 bytes in the event, because of a large text in the row.

## Your Table Becomes a Contract

Whoever reads the events depends on the names of your columns. Renaming one breaks another system, and nobody warns you.

To avoid this, write the events to a separate table, with a format chosen by you, and read only that one. It is the [outbox pattern](outbox-pattern).

## Trade-offs

- **It does not lose changes**, and does not weigh on the queries of the application.
- **One more system** to install, monitor and update.
- **There is a delay.** The search can show an old price for some moments.
- **It can repeat events** after a failure. The consumer needs to be [idempotent](idempotency).

## Interview Questions

- What changes does a query by `updated_at` not see?
- What happens to the database if the CDC reader stops for days?
- What comes in the event of a deletion, by default?
- Why is it risky for other systems to read the changes of your internal tables?

## References

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Chapter 12, "Stream Processing," sections "Databases and Streams" and "State, Streams, and Immutability"
- [Debezium Documentation — Features](https://debezium.io/documentation/reference/stable/features.html)
- [PostgreSQL Documentation — Logical Replication](https://www.postgresql.org/docs/current/logical-replication.html)
- [Google Cloud — Datastream Overview](https://cloud.google.com/datastream/docs/overview) (a managed CDC service, one of several — AWS DMS's CDC mode and Confluent's managed CDC connectors solve the same problem)
- [Netflix Tech Blog — DBLog: A Generic Change-Data-Capture Framework](https://netflixtechblog.com/dblog-a-generic-change-data-capture-framework-69351fb9099b)
