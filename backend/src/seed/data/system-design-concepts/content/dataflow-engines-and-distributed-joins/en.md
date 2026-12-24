---
version: 1.1
updatedAt: 2026-12-24
title: "Dataflow Engines and Distributed Joins"
description: "Joining 1 million sales with 1,000 products moved 1 million rows. Copying the small table moved 8,000. How Spark and similar tools join tables, and what to do when one key has 40% of the data."
difficulty: Advanced
readingTime: 5
tags:
  - Batch Processing
  - Distributed Systems
  - Data Engineering
  - Query Optimization
prerequisites:
  - MapReduce Programming Model
related:
  - label: "The MapReduce Programming Model"
    slug: mapreduce-programming-model
  - label: "Batch Processing in Distributed Systems"
    slug: batch-processing-in-distributed-systems
  - label: "Column-Oriented Storage for Analytical Workloads"
    slug: column-oriented-storage-for-analytics
  - label: "Sharding Strategies, Rebalancing, and Secondary Indexes"
    slug: sharding-strategies-rebalancing-and-secondary-indexes
---

## Overview

I have 1 million sales divided between eight machines and a table of 1,000 products. To join them, I can move the sales until each one meets its product: **1,001,000 rows** through the network. Or copy the whole product table to each machine: **8,000 rows**.

The result is the same. This lesson shows how tools such as Spark, Trino and BigQuery execute a query, and how to notice when they chose badly.

The numbers are from a simulation with eight machines.

## From Steps to a Plan

[MapReduce](mapreduce-programming-model) wrote everything to disk at each step. Today's tools see the **whole query** before starting and put together a plan:

```mermaid
flowchart LR
    A["Read sales"] --> F["Filter the month"]
    B["Read products"] --> J{"Join"}
    F --> J
    J --> G["Total per category"]
    G --> W["Save"]
```

What this allows:

- Steps that do not exchange data run together, in memory.
- The filter goes before the join.
- Only the necessary columns are read.
- If a machine dies, only its part is calculated again.

## Two Ways of Joining

**Copy the small one** (*broadcast join*). Each machine receives the complete small table and joins with the part it already has. The large one does not move.

**Shuffle both** (*shuffle join*). The rows of the two are sent by the key, and those with the same key meet on the same machine. It works with any size, and it is expensive.

| 1 million sales, 1,000 products | Rows that travel |
|---|---|
| Shuffle both | 1,001,000 |
| Copy the small one | **8,000** |

The tool chooses by the size that it **estimates**. In Spark, it copies tables up to 10 MB by default. If the estimate is wrong, you can indicate it: `/*+ BROADCAST(products) */`.

Copying a table that does not fit in the memory of each machine stops the job with a memory error.

## One Key With Too Much Data

In the shuffle, each key goes to one machine. In the simulation, one customer had 40% of the sales:

| | Largest part, of 8 |
|---|---|
| Common shuffle | **47.5%** |
| Large key divided into 8 | 12.6% |

Seven machines finish and wait for one. The sign is clear: **the job stays at 99%** for a long time.

What to do, in order:

1. **See which key it is.** Often it is `null`, or a customer "unknown". Filter it before, or treat it separately.
2. **Copy the small table**, if it fits. Without a shuffle there is no imbalance.
3. **Let the tool solve it.** Spark divides large parts by itself (`spark.sql.adaptive.enabled`, on by default since 3.2).
4. **Divide the key** (*salting*): add a number from 0 to 7 to the key of the large side, and repeat each row of the small side 8 times, one for each number.

## Before Buying More Machines

- **Filter and choose columns early.** `SELECT *` moves what nobody uses.
- **Look at the plan** (`EXPLAIN`): count the exchanges (`Exchange`).
- **Divide the files by date**, so that the filter reads only some.
- **Avoid thousands of small files.** Opening each one costs time.
- **Try on one machine.** For some tens of GB, [DuckDB](column-oriented-storage-for-analytics) tends to be simpler.

## Trade-offs

- **Copying the small one** is the fastest, and depends on fitting in memory.
- **Shuffling both** always works, and suffers with large keys.
- **More machines** do not solve an unbalanced key: seven wait in the same way.

## Interview Questions

- When does the engine copy a table in place of shuffling both?
- What does a job stopped at 99% indicate?
- How does dividing a key solve the imbalance, and what is the cost?
- Why does seeing the whole query help the execution?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 11, "Batch Processing", sections "Dataflow Engines", "Shuffling Data", "Joins and Grouping", "Query Languages", "DataFrames", and "Batch Use Cases"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Zaharia et al. — "Resilient Distributed Datasets: A Fault-Tolerant Abstraction for In-Memory Cluster Computing" (NSDI 2012)](https://www.usenix.org/conference/nsdi12/technical-sessions/presentation/zaharia)
- [Apache Spark Documentation — "Performance Tuning", join strategy hints and automatic broadcast joins](https://spark.apache.org/docs/latest/sql-performance-tuning.html)
- [Apache Flink Documentation — "Execution Mode (Batch/Streaming)"](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/execution_mode/)
- [Data Dynamics — "Conquering PySpark Data Skew: Rescuing Jobs Stuck at 99%"](https://www.data-dynamics.io/en/blog/pyspark-data-skew)
