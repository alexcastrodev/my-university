---
version: 1.1
updatedAt: 2026-12-24
title: "Sharding Strategies, Rebalancing, and Secondary Indexes"
description: "With shards by date, one of the eight received 100% of the writes. By hash, one famous key put 56% in a single one. How to choose the key, split a hot one, move shards, and what a search without the key costs."
difficulty: Advanced
readingTime: 6
tags:
  - Sharding
  - Distributed Systems
  - Scalability
  - Data Modeling
prerequisites:
  - Consistent Hashing
related:
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: Distributed ID Generation
    slug: distributed-id-generation
  - label: Polyglot Persistence
    slug: polyglot-persistence
---

## Overview

I divided a table between eight servers, by date. As every new row is from today, **one server received 100% of the writes** and seven stayed idle. I paid for eight and used one.

Sharding is dividing the data between several servers. The hard part is choosing by what to divide. This lesson compares the options.

The numbers are from a simulation with 100 thousand writes and eight shards.

## First: Do You Need It?

Sharding makes joins, transactions and unique rules between servers difficult, and it is hard to undo. Try before:

- **Many reads**: replicas and cache.
- **Slow queries**: indexes.
- **Large table**: partitions on the same server, and archiving the old data.
- **A larger server.** One PostgreSQL handles terabytes.

Shard when the **writes** or the **size** do not fit in one machine. Or to separate customers, by isolation or by law.

## By Range or by Hash

```mermaid
flowchart TB
    W["Rows of today"] --> R{"By date"}
    W --> H{"By hash"}
    R --> R8["Shard 8: 100%"]
    R --> R1["Shards 1 to 7: idle"]
    H --> HA["All: about 12.5% each"]
```

| | By range (`2026-12`) | By hash of the key |
|---|---|---|
| Writes of today | 100% in one shard | from 12.4% to 12.6% in each |
| "Everything from December" | one shard | all of them |
| Risk | a key that always grows | losing the order |

You can join the two: hash of the customer, and order by date **inside** the shard. "The orders of customer 7 in December" goes to a single shard and comes in order. It is what Cassandra and DynamoDB do with the two parts of the key.

**The best key is what appears in almost all the queries.** In a system for companies, it tends to be the company.

## The Hot Key

The hash distributes **keys**, and not work. I simulated a celebrity with half of all the writes:

| | Shard with the most writes |
|---|---|
| Common hash | **56.3%** |
| Celebrity divided into 100 keys | 13.3% |

To divide, add a random number to the key: `famous:0` to `famous:99`. The price is reading the 100 and joining them. Do it only for the few keys that need it.

## Moving Shards

With `hash % number of servers`, adding a server moves almost everything: see [Consistent Hashing](consistent-hashing). The usual solution is to create **many more shards than servers** from the start, such as 1,000 shards in 10 servers. To grow, move whole shards.

Moving uses network and disk of servers that are already busy. Leave the decision to a person, or put a limit on the speed. A slow server taken for dead starts a move, which leaves the others slow too.

Somebody also needs to know where each shard is: a router in front (`mongos`), the client itself, or any node that forwards.

## Searching Without the Key

The orders are divided by customer, and somebody searches by product:

| | Index in each shard | Global index |
|---|---|---|
| Write | one shard | two or more |
| Search | **asks all** | one shard |
| Is it up to date? | yes | in general, a little late |

Asking all has a hidden price: the answer waits for the slowest one. If each shard is slow in 1% of the calls:

| Shards consulted | Searches that are slow |
|---|---|
| 1 | 1% |
| 8 | 7.7% |
| 100 | **63.4%** |

If this search is frequent, copy the data to a table divided by product, or to a search system.

## Trade-offs

- **By range**: good for periods, and easy to concentrate the load.
- **By hash**: balanced, and searches by period go to all.
- **One shard per customer**: easy to isolate and to delete, and the largest customer may not fit.

## Interview Questions

- Why does sharding by date concentrate the writes?
- Why does the hash not solve the problem of the celebrity?
- What do you try before sharding?
- Why does a search in 100 shards become slow in 63% of the cases?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 7, "Sharding"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [MongoDB Manual — Shard Keys: ranged vs. hashed sharding](https://www.mongodb.com/docs/manual/core/sharding-shard-key/)
- [AWS — Using Global Secondary Indexes in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html)
- [Vitess Docs — Resharding](https://vitess.io/docs/user-guides/configuration-advanced/resharding/)
