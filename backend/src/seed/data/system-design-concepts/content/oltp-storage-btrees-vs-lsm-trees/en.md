---
version: 1.1
updatedAt: 2026-12-24
title: "OLTP Storage Engines: B-Trees vs. LSM-Trees"
description: "To save 157 MB of data with random keys, the B-tree wrote 18 GB to disk and the LSM tree 1.3 GB. How each one stores data, why the order of the key changes everything, and which one your database uses."
difficulty: Intermediate
readingTime: 6
tags:
  - Data Storage
  - Database Internals
  - Indexing
  - Performance
prerequisites:
  - Basic database indexing concepts
related:
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: Column-Oriented Storage for Analytics
    slug: column-oriented-storage-for-analytics
---

## Overview

I saved the same 1.5 million small records in two databases. They add up to 157 MB. One wrote **1.3 GB** to disk and took 5 seconds. The other wrote **18 GB** and took 71 seconds.

The first uses an **LSM tree**, and the second a **B-tree**. Almost every database uses one of the two. This lesson shows how they work and when the difference appears.

I used LevelDB (LSM) and SQLite (B-tree) inside Node.js 24, with 1 GB of memory.

## The B-Tree: Each Thing in Its Place

The data stays in **pages** of a fixed size, in the order of the key. To find a key, go down from the root to the right page, in 3 or 4 steps.

To save, find the page and change it there. Changing 100 bytes requires writing the **whole page**, of 4 to 16 KB. Before, the change goes to a log, to survive a crash.

PostgreSQL, MySQL, SQLite, Oracle and SQL Server use it.

## The LSM Tree: Write Now, Organize Later

```mermaid
flowchart LR
    W["Write"] --> M["Memory, in order"]
    M -->|"full"| F1["New file"]
    F1 -->|"join, in the background"| F2["Larger files"]
    R["Read"] --> M
    R --> F1
    R --> F2
```

1. The write goes to memory and to a log.
2. When the memory fills up, it becomes a file in order, which never changes again.
3. In the background, the files are joined, and the old versions leave. It is called **compaction**.

A read may need to look in several files. A **Bloom filter** in each file says "it is not here" without opening it.

RocksDB, Cassandra, ScyllaDB and HBase use it.

## The Result

| 1.5 million records | LSM | B-tree |
|---|---|---|
| Write, with random keys | **5 s** | 71 s |
| Written to disk | **1.3 GB** | 18 GB |
| Final size | 170 MB | 194 MB |
| Read a key, middle | 0.001 ms | 0.003 ms |
| Read 100 thousand in order | 81 ms | 64 ms |

The reading times are similar because everything fits in memory. With data larger than the memory, the B-tree tends to win in reading. I did not measure that case.

Writing many times the same data also wears out the SSD. It is called **write amplification**: here, 8 times against 117.

## The Order of the Key Changes Everything

I repeated the B-tree test, only changing the keys from random to **increasing**:

| B-tree | Random keys | Increasing keys |
|---|---|---|
| Time | 71 s | **3.7 s** |
| Written to disk | 18 GB | **0.4 GB** |

With increasing keys, the new ones always go to the last page. With random ones, each one changes a different page.

So before changing database, change the key: use `bigint` or [UUID v7](distributed-id-generation) in place of UUID v4.

## Which One to Choose

You almost never choose directly: it comes with the database.

| Situation | Tends to be better |
|---|---|
| Common application, with reads and transactions | B-tree |
| Many writes with keys out of order: events, metrics, messages | LSM |
| The time of each read needs to be predictable | B-tree |

In an LSM, monitor the compaction. If the writes arrive faster than it can organize, the reads get slower, and the database starts to hold the writes.

## Each Index Is Another Tree

Creating an index is creating one more tree, which each write also updates. Create the ones that your queries use, and delete the others.

An index with all the columns of the query avoids going to the table: in PostgreSQL, `CREATE INDEX ... INCLUDE (...)`.

## Trade-offs

- **B-tree**: predictable reading, and expensive random writing.
- **LSM**: cheap writing, and work in the background that competes with your queries.
- **My test is of one case.** Measure with your data and with a volume larger than the memory.

## Interview Questions

- Why does a B-tree write 18 GB to save 157 MB?
- How does an LSM tree manage to write so little?
- What is a Bloom filter for in an LSM tree?
- Why does UUID v4 hurt a B-tree?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 4, "Storage and Retrieval", section "Storage and Indexing for OLTP"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [RocksDB Wiki — Leveled Compaction and the LSM-tree structure](https://github.com/facebook/rocksdb/wiki/Leveled-Compaction)
- [PostgreSQL Documentation — B-Tree Indexes (internal structure and implementation)](https://www.postgresql.org/docs/current/btree.html)
- [ScyllaDB Engineering — Compaction Series: Size-Tiered Compaction (write, read, and space amplification trade-offs)](https://www.scylladb.com/2018/01/17/compaction-series-space-amplification/)
