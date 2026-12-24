---
version: 1.1
updatedAt: 2026-12-24
title: The MapReduce Programming Model
description: "Counting 2 million visits on eight machines sent 2 million pairs through the network. Adding up before sending, it was 8,000. The idea of map, group and reduce, and why it lives on inside Spark and SQL."
difficulty: Intermediate
readingTime: 4
tags:
  - Distributed Systems
  - Data Processing
  - Batch Processing
  - Functional Programming
prerequisites:
  - label: "Batch Processing in Distributed Systems"
    slug: batch-processing-in-distributed-systems
  - Basic familiarity with functional programming (map/reduce/fold)
related:
  - label: "Batch Processing in Distributed Systems"
    slug: batch-processing-in-distributed-systems
---

## Overview

I simulated counting 2 million visits per page, on eight machines. In the simple version, **2 million** pairs traveled through the network. With one change, **8,000**: 250 times fewer.

MapReduce is a way of dividing a calculation between many machines. Google published it in 2004, and almost nobody writes it directly today. But Spark, BigQuery and the `GROUP BY` of a distributed database do the same steps inside.

## You Already Know It

In the terminal, the most visited pages of a log:

```bash
awk '{print $7}' access.log | sort | uniq -c | sort -rn | head -5
```

1. `awk` takes the page of each line: it is the **map**.
2. `sort` puts equal ones together: it is the **grouping** (*shuffle*).
3. `uniq -c` counts each group: it is the **reduce**.

MapReduce does the same with the data on many machines:

```mermaid
flowchart LR
    A["Machine 1: map"] --> N{"Shuffle: each key goes to one machine"}
    B["Machine 2: map"] --> N
    N --> C["reduce: /home"]
    N --> D["reduce: /cart"]
```

- **Map** looks at one record at a time, without knowing the others. So it can run on any machine.
- **Reduce** receives all the values of **one key**. So different keys can run on different machines.
- You write the two functions. The framework does the rest, including running again what failed.

## The Expensive Part Is the Shuffle

Map and reduce use the machine itself. The shuffle uses the network and the disk. To reduce it, add up on each machine **before** sending (*combiner*):

| 2 million visits, 1,000 pages, 8 machines | Pairs in the network |
|---|---|
| Each visit becomes a pair | 2,000,000 |
| Adding up before sending | **8,000** |

It only works for calculations that can be done in parts, such as sum, count, minimum and maximum. **The average cannot**:

| | Result |
|---|---|
| Average of `10, 20, 30, 100` | 40 |
| Average of the averages of `10, 20, 30` and of `100` | **60** |

Send the sum and the count, and divide only at the end. This error is common in dashboards that calculate the average of averages, and the same happens with percentiles.

## Why Nobody Writes It Any More

- **Each step writes to disk** before the next one starts. A calculation with ten steps reads and writes ten times.
- **A join is manual**, with dozens of lines.
- **SQL says the same in one line.**

Today's tools keep the idea and improve the execution: see [Dataflow Engines and Distributed Joins](dataflow-engines-and-distributed-joins).

## What Remains Useful

When a query in Spark or in a data warehouse is slow, look for the shuffle in the plan (`Exchange`, `Shuffle`). The questions are the same as in 2004:

1. Can I filter **before** the shuffle?
2. Can I add up before?
3. Does one key have much more data than the others?

## Trade-offs

- **Simple functions, without state**, are easy to divide and to repeat.
- **The shuffle** is the price of any grouping in several machines.
- **On one machine**, a `GROUP BY` is faster than all of this.

## Interview Questions

- What does each step do: map, shuffle and reduce?
- Why is the shuffle the most expensive part?
- Why can you not calculate the average of averages?
- What do Spark and SQL do better than the original MapReduce?

## References

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Chapter 11, "Batch Processing," section "Batch Processing Models: MapReduce"
- Jeffrey Dean and Sanjay Ghemawat, ["MapReduce: Simplified Data Processing on Large Clusters"](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/) (OSDI 2004)
- Matei Zaharia et al., ["Resilient Distributed Datasets: A Fault-Tolerant Abstraction for In-Memory Cluster Computing"](https://www.usenix.org/conference/nsdi12/technical-sessions/presentation/zaharia) (NSDI 2012) — the paper behind Spark's in-memory alternative to disk-based MapReduce
- [Apache Spark Documentation — RDD Programming Guide](https://spark.apache.org/docs/latest/rdd-programming-guide.html)
- [Apache Hadoop — MapReduce Tutorial](https://hadoop.apache.org/docs/stable/hadoop-mapreduce-client/hadoop-mapreduce-client-core/MapReduceTutorial.html)
