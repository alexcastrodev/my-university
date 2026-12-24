---
version: 1.1
updatedAt: 2026-12-24
title: "Operational vs. Analytical Systems: OLTP, OLAP, and Data Warehousing"
description: "Four reports beside the store made the slowest queries 3 times slower. And a transaction left open made a table of 1,000 rows grow 17 times. Why separate operation and analysis, and the steps before a data warehouse."
difficulty: Beginner
readingTime: 5
tags:
  - Data Modeling
  - Scalability
  - Fundamentals
  - Data Warehousing
prerequisites:
  - Basic relational database concepts
related:
  - label: Polyglot Persistence
    slug: polyglot-persistence
  - label: Change Data Capture (CDC)
    slug: change-data-capture
  - label: Batch Processing in Distributed Systems
    slug: batch-processing-in-distributed-systems
---

## Overview

The store reads one order at a time. The report reads all of them. I ran the two in the same PostgreSQL 18, with 6 million orders:

| The queries of the store | Per second | Median | The 1% slowest |
|---|---|---|---|
| Alone | 32,292 | 0.43 ms | 1.28 ms |
| With 4 reports at the same time | 27,612 | 0.38 ms | **3.66 ms** |

It got worse, and did not stop. For a small company, this is acceptable, and one report alone took half a second. The test was on a machine with 14 processors, with everything in memory. On a small server, or with data on the disk, the store suffers much more.

There is another damage, which the times do not show.

## The Report That Swells the Tables

PostgreSQL keeps the old versions of a row while some transaction can still see them. I updated a table of 1,000 rows for 4 seconds:

| | Size |
|---|---|
| Without anything open | 144 kB |
| With a transaction of a report open beside it | **2,528 kB** |

It was not even working: it had already read the data, and forgot to close. Every cleaning of the database waits for the oldest transaction. A report of 2 hours, or a forgotten window of an SQL tool, makes **all** the active tables grow.

Protect yourself: `idle_in_transaction_session_timeout` and `statement_timeout` for the user of the reports.

## Two Types of Work

| | Operation (OLTP) | Analysis (OLAP) |
|---|---|---|
| Question | the order 42 | the sales per month and region |
| Rows read | a few | millions |
| Who asks | the application, thousands per second | people, a few per minute |
| Data | the current state | the history |
| Storage | by row | [by column](column-oriented-storage-for-analytics) |

The operation deletes the past: the customer moves, and the old address disappears. The analysis wants to know where they lived **when** they bought.

## The Steps

```mermaid
flowchart LR
    P[("Store database")] -->|"1"| R[("Read copy")]
    P -->|"2. every night"| F["Files in columns"]
    P -->|"3. log of changes"| W[("Data warehouse")]
    O["Payments, ads, support"] --> W
    F --> D["DuckDB"]
    W --> B["Panels"]
```

Climb only when the previous step is not enough:

1. **A read copy** only for reports. It solves the competition for the processor. But a long query can delay the copy or be cancelled by it.
2. **Export every night** to Parquet files, and query with DuckDB. It costs almost nothing and handles hundreds of millions of rows.
3. **A data warehouse**: BigQuery, Snowflake, ClickHouse. It is worth it when there are many sources to cross, many people asking or billions of rows.

## Loading the Data

Today the raw data are loaded first and transformed later, inside the warehouse (*ELT*). If the rule changes, recalculate without searching for everything again.

- **Name the numbers once.** "Active customer" has five definitions in five panels, and the meeting becomes a discussion about which is right.
- **Take only what is needed.** Remove or hide personal data on the way.
- **Show the age of the data**: "updated today, 3 am".

And the path back exists: the score calculated in the warehouse returns to the application. Treat it as a copy, and not as the source.

## Trade-offs

- **The same database**: current data, without a copy, and one harms the other.
- **Read copy**: simple, and the format continues to be bad for analysis.
- **Data warehouse**: made for this, some hours late and one more system.

## Interview Questions

- Why does an open transaction make other tables grow?
- Why does the median not show the problem?
- What does the operation delete that the analysis needs?
- When does DuckDB with files solve it before a data warehouse?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 1, "Trade-Offs in Data Systems Architecture", section "Operational Versus Analytical Systems"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Google Cloud — BigQuery storage overview (columnar storage and the Capacitor format)](https://cloud.google.com/bigquery/docs/storage_overview)
- [Snowflake Documentation — Key Concepts & Architecture](https://docs.snowflake.com/en/user-guide/intro-key-concepts)
- [Uber Engineering — Uber's Big Data Platform: 100+ Petabytes with Minute Latency](https://www.uber.com/blog/uber-big-data-platform/)
