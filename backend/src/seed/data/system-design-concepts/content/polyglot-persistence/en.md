---
version: 1.1
updatedAt: 2026-12-24
title: Polyglot Persistence
description: "PostgreSQL read 46 thousand sessions per second, and Redis 157 thousand. Before having five databases, see how far one goes, and what each new one costs in copies, failures and backup."
difficulty: Intermediate
readingTime: 5
tags:
  - Databases
  - Data Modeling
  - Scalability
  - Fundamentals
prerequisites:
  - Basic SQL and relational modeling
  - What a key-value store is
related:
  - CAP Theorem
  - Caching Strategies and CDNs
  - Consistent Hashing
  - The Cassandra Query Language: Keyspaces, Tables, and CQL Types
  - HBase's Data Model, CRUD, and Table Administration
  - The Property Graph Model and Cypher CRUD Basics
---

## Overview

*Polyglot persistence* is using a different database for each type of data. The idea is good, and the common error is starting with five.

I read sessions by key, 20 connections at the same time:

| | Per second | The 1% slowest |
|---|---|---|
| PostgreSQL 18 | 46,647 | 0.95 ms |
| Redis 8 | **157,536** | 0.25 ms |

Redis is 3 times faster. And 46 thousand per second is more than the great majority of systems will need. The right question is not "which is the fastest?". It is "**does what I already have solve it?**".

## What Each One Does Best

| Type | Examples | For what | What it does badly |
|---|---|---|---|
| Relational | PostgreSQL, MySQL | orders, money, users | some extremes of volume |
| Key and value | Redis, Valkey | cache, session, counters | questions about the content |
| Documents | MongoDB | records of varied formats | data shared among many |
| Search | Elasticsearch, OpenSearch | text, relevance, filters | being the source of truth |
| Columns | ClickHouse, BigQuery | reports over billions | changing one row |
| Objects | S3, R2 | photos, videos, backups | searching by content |

## How Far PostgreSQL Goes

| Need | In PostgreSQL | Change when |
|---|---|---|
| Varied fields | `jsonb` | |
| Text search | `tsvector`, `pg_trgm` | relevance is the product |
| Search by meaning | `pgvector` | hundreds of millions of vectors |
| Task queue | `FOR UPDATE SKIP LOCKED` | tens of thousands per second |
| Cache | `UNLOGGED` table | the database is the bottleneck |
| Distance | PostGIS | |

Files are the exception: put them in [object storage](object-storage-and-direct-upload) from the beginning.

## What the Second One Costs

```mermaid
flowchart LR
    A["Application"] --> P[("PostgreSQL: the truth")]
    P -->|"log of changes"| E[("Search")]
    P -->|"log of changes"| R[("Cache")]
```

**The copies differ.** Writing to the two by the same code left 283 of 1,000 products different, in a test of [another lesson](unbundling-the-database-and-dataflow), without any failure. Choose **one source**, and feed the others by the log of changes.

**There is no transaction between them.** The order exists in one, and still does not exist in the other. The screen needs to live with this.

**The availability multiplies.** If an operation needs three databases with 99.9% each, it has 99.7%. Ask of each one: if it falls, does the application stop or lose a function?

**The backup is not the same.** Restoring two databases to "yesterday, 10 am" gives two slightly different moments. The copies should be **rebuildable** from the source, and then only it needs a perfect backup.

And there are updates, passwords, monitoring and somebody who understands each one at 3 in the morning.

## How to Decide

1. **Measure** the problem in the current database. An index solves most of them.
2. **Write the limit** that justifies the change: "when the search passes 200 ms at the peak".
3. **Add one**, for **one** function.
4. **Define what happens when it falls**, and test it: see [Chaos Engineering](chaos-engineering).

## Trade-offs

- **One database**: transactions, one backup and less to learn. Some functions stay average.
- **Several**: each one excellent at its function, and the work of keeping them equal is yours.
- **Services managed by the cloud** reduce the operation, and not the differences between the copies.

## Interview Questions

- Why have a single source of the truth?
- What can happen between writing to the database and writing to the search?
- How do you restore the backup of two databases to the same moment?
- What limit would make you leave PostgreSQL for text search?

## References

- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly, 2nd Edition) — Chapter 2, "Data Models and Query Languages"
- Luc Perkins, Eric Redmond, and Jim R. Wilson, [*Seven Databases in Seven Weeks*](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) (Pragmatic Bookshelf, 2nd Edition, 2018) — Chapter 9, "Wrapping Up" ("Genres Redux")
- [AWS — Amazon S3 vs. Amazon RDS: When to Use Which](https://aws.amazon.com/products/storage/)
- [MongoDB — Relational vs. Document Databases](https://www.mongodb.com/resources/compare/relational-vs-non-relational-databases)
- [Martin Fowler — Polyglot Persistence](https://martinfowler.com/bliki/PolyglotPersistence.html)
