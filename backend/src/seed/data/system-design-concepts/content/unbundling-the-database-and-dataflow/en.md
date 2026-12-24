---
version: 1.1
updatedAt: 2026-12-24
title: "Unbundling the Database and Dataflow Architecture"
description: "The code saved in the database and in the search. With two people editing, 283 of 1,000 products were different between the two, without any failure. Why one place should decide the order, and how to rebuild the copies."
difficulty: Advanced
readingTime: 5
tags:
  - Streaming
  - Data Integration
  - Event-Driven Architecture
  - Distributed Systems
  - Data Consistency
prerequisites:
  - Change Data Capture
related:
  - label: "Change Data Capture (CDC)"
    slug: change-data-capture
  - label: "Event Sourcing and CQRS"
    slug: event-sourcing-and-cqrs
  - label: "Dataflow Patterns: Databases, Services, and Events"
    slug: dataflow-patterns-databases-services-events
  - label: "Read/Write Splitting and CQRS-Lite"
    slug: read-write-splitting-and-cqrs-lite
  - label: "Stream Joins and Exactly-Once Processing"
    slug: stream-joins-and-exactly-once
---

## Overview

The code saves the product in the database and then in the search. Two people edit the same product at almost the same moment. In 1,000 products, **283** ended up with one name in the database and another in the search. No call failed, and there was no error in the log.

A real system has several stores: database, search, cache, reports. This lesson shows how to keep them equal.

I ran the test with PostgreSQL 18, and a second table in the place of the search.

## Why They Became Different

```mermaid
sequenceDiagram
    participant A as Ana
    participant D as Database
    participant S as Search
    participant B as Bia
    A->>D: name = A
    B->>D: name = B
    B->>S: name = B
    A->>S: name = A
    Note over D,S: database: B, search: A
```

Each store received the two writes in a different order. This is the problem of the **dual write**, and it appears even when everything works. If the second call fails, there is one more.

| How the search is updated | Different, of 1,000 |
|---|---|
| The code writes in the two places | **283** |
| The database writes, and a log passes the changes in order | **0** |

## One Source, Several Copies

The solution is to separate the data into two types:

- **The source**: one place that decides what is true and in what order. In general, your database.
- **The copies**: search, cache, reports. They are made **from** the source, and nobody writes to them directly.

```mermaid
flowchart LR
    W["Write"] --> D[("Database: the source")]
    D --> L["Changes, in order"]
    L --> S["Search"]
    L --> C["Cache"]
    L --> R["Reports"]
```

The changes come out through [CDC](change-data-capture) or [Outbox](outbox-pattern). As all the copies follow the same order, they arrive at the same result.

A database already does this inside: the table is the source, and the indexes are copies updated from it. The idea of "unbundling the database" is to do the same outside, with a specialized tool for each use.

## The Best Part: Rebuilding

If a copy is wrong, **delete it and build it again**. It has nothing that is not in the source.

This changes how you work. To change the format of the search:

1. Create a new index, alongside the old one.
2. Fill it from the source.
3. Compare the two.
4. Change the reads to the new one. If something goes wrong, go back.

If you cannot rebuild a copy, it has become a source without anybody deciding it. Test the reconstruction before needing it, and note how long it takes.

## What It Costs

- **The copies are late**, usually by less than one second. Whoever has just saved may not find the product in the search. Read from the source on the screen that comes right after saving.
- **Each copy is one more system** to install, monitor and pay for.
- **A rule such as "unique name"** should be checked in the source. The copy is always from the past.

Watch the delay of each copy and compare the counts from time to time: `count(*)` in both already discovers a lot.

## Start With Less

PostgreSQL does text search, JSON, queues and vectors. While it is enough, there is only one place, and none of this is necessary. Separate a part when you have **measured** that it is not enough.

## Trade-offs

- **One database**: always equal, and with limits in each specialty.
- **Several stores**: each one excellent at its work, and always a little late.
- **Writing in two places**: it looks simple, and it is the option that does not work.

## Interview Questions

- How can database and search become different without any failure?
- What is the difference between a source and a copy?
- How do you change the format of a search index without stopping?
- Why check a unique name in the source, and not in the search?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 13, "A Philosophy of Streaming Systems", sections "Data Integration", "Unbundling Databases", "Designing Applications Around Dataflow", and "Aiming for Correctness"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Martin Kleppmann — "Turning the Database Inside-Out with Apache Samza" (Confluent)](https://www.confluent.io/blog/turning-the-database-inside-out-with-apache-samza/)
- [Jay Kreps — "Questioning the Lambda Architecture" (O'Reilly Radar)](https://www.oreilly.com/radar/questioning-the-lambda-architecture/)
- [J. H. Saltzer, D. P. Reed, and D. D. Clark — "End-to-End Arguments in System Design" (ACM Transactions on Computer Systems, 1984)](https://dl.acm.org/doi/10.1145/357401.357402)
- [Jay Kreps — "The Log: What every software engineer should know about real-time data's unifying abstraction" (LinkedIn Engineering)](https://web.archive.org/web/20260612105408/https://engineering.linkedin.com/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying)
