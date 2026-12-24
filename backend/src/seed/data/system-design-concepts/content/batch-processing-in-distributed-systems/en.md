---
version: 1.1
updatedAt: 2026-12-24
title: Batch Processing in Distributed Systems
description: "I ran the same daily job twice and the total doubled. How to write a job that can be repeated, why repeating one task is better than repeating everything, and when a large cluster is not necessary."
difficulty: Intermediate
readingTime: 5
tags:
  - Distributed Systems
  - Data Processing
  - Scalability
  - Fault Tolerance
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - Basic familiarity with distributed systems
  - Unix command-line pipes basics
related:
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: Consensus and Coordination Services
    slug: consensus-and-coordination-services
  - label: Object Storage and the Direct-Upload Pattern
    slug: object-storage-and-direct-upload
  - label: Horizontal vs. Vertical Scaling
    slug: horizontal-vs-vertical-scaling
---

## Overview

A job adds up the sales of the day and saves the total. It failed at the end, and somebody ran it again. The total of 1,000 became **2,000**.

Batch processing is reading a lot of data that is already there, calculating, and saving a result. Reports, invoices and the training of models work this way. Nobody is waiting for the answer in seconds, but the job **will** fail some day, and needs to be able to run again.

I ran the tests with PostgreSQL 18. The failure numbers are calculated.

## The Main Rule: Replace, and Not Add

| The job writes with | After running twice |
|---|---|
| `INSERT` | 2,000 |
| Delete the day and insert, in one transaction | **1,000** |

```sql
BEGIN;
DELETE FROM daily_total WHERE day = '2026-12-23';
INSERT INTO daily_total
SELECT sold_at::date, sum(amount) FROM sales
WHERE sold_at >= '2026-12-23' AND sold_at < '2026-12-24'
GROUP BY 1;
COMMIT;
```

With files, the same idea: write to a new folder and, at the end, exchange it with the old one. Whoever reads never sees half of the result.

Three habits help:

- **Do not change the input.** With it intact, an error in the code is solved by correcting and running again.
- **Receive the day as a parameter.** With `now()` inside, running yesterday's job today gives another result.
- **Keep the previous result** for some time, to be able to go back.

## Dividing the Work

```mermaid
flowchart LR
    I["Input, in parts"] --> T1["Task 1"]
    I --> T2["Task 2: failed"]
    I --> T3["Task 3"]
    T2 -->|"only this one again"| T2B["Task 2, on another machine"]
    T1 --> O["Result"]
    T2B --> O
    T3 --> O
```

Large jobs are divided into tasks, on many machines. With many machines, some failure is almost certain. Suppose that each task fails 1 time in 1,000:

| Tasks | Whole job without any failure | If one failure repeats everything | If it repeats only the task |
|---|---|---|---|
| 1,000 | 36.8% | 2.7 times the work | 1.001 times |
| 5,000 | 0.7% | **149 times** | 1.001 times |

So the tools repeat **one task**. This only works because the input does not change and the task has no effects outside. A task that sends e-mails will send them twice: put the sending in a queue, with a key that avoids repetition.

## One Machine May Be Enough

Many "big data" jobs fit on a laptop. In order:

1. SQL in your own database, at a time with few users, or in a replica.
2. DuckDB on one machine, reading Parquet files: see [Column-Oriented Storage](column-oriented-storage-for-analytics).
3. The warehouse of the cloud (BigQuery, Snowflake).
4. Spark, when the data does not fit in the previous ones or the calculation is not SQL.

## Scheduling

`cron` is enough for one job. When one depends on another, use an orchestrator, such as Airflow or Dagster: it knows the order, repeats what failed and shows where it stopped.

Two things that everybody forgets:

- **Warn when it did not run.** A job that did not start does not generate an error. Watch the age of the last result.
- **Do not let two run together.** Use a lock, or `concurrencyPolicy: Forbid` in the Kubernetes `CronJob`.

## Batch or Stream

| | Batch | [Stream](stream-processing-time-and-windows) |
|---|---|---|
| Result | hours later | seconds later |
| Correct an error | run again | more difficult |
| Data that arrives late | already arrived | needs a rule |

Begin with batch. A job every 15 minutes solves many cases called "real time".

## Trade-offs

- **Recalculating everything** is simple and safe, and costs more machine.
- **Calculating only the new part** is cheap, and needs care with what arrives late.
- **A cluster** processes much more, and adds network, machines and people to take care of it.

## Interview Questions

- How do you write a job that can run twice without error?
- Why should the date be a parameter, and not `now()`?
- Why do the tools repeat a task and not the whole job?
- How do you discover that a job did not run?

## References

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Chapter 11, "Batch Processing," section "Batch Processing in Distributed Systems"
- Jeffrey Dean and Sanjay Ghemawat, ["MapReduce: Simplified Data Processing on Large Clusters"](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/) (OSDI 2004)
- [Apache Spark Documentation — Cluster Mode Overview](https://spark.apache.org/docs/latest/cluster-overview.html) (resource manager options, including YARN and Kubernetes)
- [Kubernetes Documentation — Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/job/)
- Pinterest Engineering — ["Next Gen Data Processing at Massive Scale At Pinterest With Moka (Part 1 of 2)"](https://medium.com/pinterest-engineering/next-gen-data-processing-at-massive-scale-at-pinterest-with-moka-part-1-of-2-39a36d5e82c4)
