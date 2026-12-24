---
version: 1.1
updatedAt: 2026-12-24
title: "Column-Oriented Storage for Analytical Workloads"
description: "The same sum over 5 million rows took 176 ms in PostgreSQL and 3 ms in DuckDB. Why storing by column makes reports fast, what it costs when changing rows, and when your database is already enough."
difficulty: Intermediate
readingTime: 5
tags:
  - Data Storage
  - OLAP
  - Database Internals
  - Performance
prerequisites:
  - "Operational vs. Analytical Systems: OLTP, OLAP, and Data Warehousing"
related:
  - label: "Operational vs. Analytical Systems: OLTP, OLAP, and Data Warehousing"
    slug: operational-vs-analytical-systems
  - label: "OLTP Storage Engines: B-Trees vs. LSM-Trees"
    slug: oltp-storage-btrees-vs-lsm-trees
---

## Overview

I put the same 5 million sales in two databases and asked for the total per store. PostgreSQL took **176 ms**. DuckDB took **3 ms**, on the same machine.

The difference is in how the data is on disk: PostgreSQL stores **by row**, and DuckDB **by column**. This lesson shows why it matters so much, and where the row wins.

I used PostgreSQL 18 and DuckDB 2.0, with a table of 21 columns, all in memory.

## Row and Column

```mermaid
flowchart LR
    subgraph L["By row"]
        L1["id 1, day, store, qty, 17 more"]
        L2["id 2, day, store, qty, 17 more"]
    end
    subgraph C["By column"]
        C1["all the stores"]
        C2["all the qty"]
        C3["the others, not read"]
    end
```

The report needs 2 of the 21 columns. By row, the database passes through all 21 to pick up the 2. By column, it reads only the two.

| 5 million rows | PostgreSQL (row) | DuckDB (column) |
|---|---|---|
| Total per store | 176 ms | **3 ms** |
| Total of one month | 75 ms | **1 ms** |
| Size | 641 MB | **172 MB** |
| 1,000 changes, one at a time | **197 ms** | 690 ms |

DuckDB also used several processors at the same time. So the difference does not come only from the format.

## Where the Speed Comes From

1. **It reads less**: only the columns requested.
2. **It compresses better.** Values of one column are similar. "Store 7" repeated 1,000 times becomes "store 7, 1,000 times".
3. **It skips blocks.** Each block keeps the smallest and the largest value. If the month requested is not between them, the block is not read. This works well when the data is ordered by date.
4. **It calculates in batches**, and not row by row.

The third explains the 1 ms: the rows were in order of date.

## Where It Is Bad

Changing one row requires touching each column, in compressed blocks. That is why the changes took 3.5 times as long here. In the systems of the cloud, with files that never change, the difference is much larger.

Insert **in batches** of thousands of rows. Many small insertions create many small files, and the reads become slow.

It also does not replace the main database: transactions, unique rules and many users changing small things are the work of the row.

## The Usual Tools

| Need | Example |
|---|---|
| Analyze files on your machine, or inside the application | DuckDB, with Parquet |
| Dashboards with many users and data arriving all the time | ClickHouse |
| Data of the whole company | BigQuery, Snowflake, Redshift |
| PostgreSQL with some reports | what you already have, plus a summary table |

**Parquet** is the most used column file. Tables in several files, with history and changes, use **Iceberg** or **Delta** on top.

## When to Start

Not at the first slow report. In order:

1. An index, or a summary table updated each hour.
2. A replica only for reports, so as not to disturb the users.
3. A column database, when the reports read tens of millions of rows and the two previous ones are not enough.

On arriving at the third, the data passes to live in two places, and somebody takes care of the copy: see [CDC](change-data-capture).

## Trade-offs

- **By column**: excellent for adding up many rows, and bad for changing few.
- **By row**: excellent for opening and changing one order, and slow in large sums.
- **Two databases** give the best of each, with some delay between them.

## Interview Questions

- Why does a sum of one column read less in a column database?
- Why does a column compress better than a row?
- How does the order of the data help to skip blocks?
- What do you try before adopting a separate database for reports?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 4, "Storage and Retrieval", section "Data Storage for Analytics"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Snowflake Documentation — Micro-partitions & Data Clustering](https://docs.snowflake.com/en/user-guide/tables-clustering-micropartitions)
- [ClickHouse Documentation — Architecture Overview (columnar storage and vectorized query execution)](https://clickhouse.com/docs/development/architecture)
- [Boncz, Zukowski, Nes — "MonetDB/X100: Hyper-Pipelining Query Execution" (CIDR 2005)](https://www.cidrdb.org/cidr2005/papers/P19.pdf)
