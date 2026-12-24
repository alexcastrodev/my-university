---
version: 1.1
updatedAt: 2026-12-24
title: "Multi-Leader and Leaderless Replication"
description: "Two PostgreSQL servers accepted writes to the same row. Each one ended up with the value of the other, and no client saw an error. When several places can write, how conflicts are resolved, and what a quorum guarantees."
difficulty: Advanced
readingTime: 6
tags:
  - Replication
  - Distributed Systems
  - Consistency Models
  - Conflict Resolution
prerequisites:
  - Single-Leader Replication
related:
  - label: "Single-Leader Replication"
    slug: single-leader-replication
  - label: "Designing a Distributed Key-Value Store"
    slug: key-value-store-design
  - label: "CAP Theorem"
    slug: cap-theorem
---

## Overview

I configured two PostgreSQL servers to accept writes and copy to each other. At the same time, I changed the title of a page to `B` in the first and to `C` in the second. The two answered "ok". When they exchanged the changes, the first had `C` and the second had `B`. **They swapped the values**, and will stay different forever.

With more than one place accepting writes, conflicts exist. This lesson shows the two models and the ways of dealing with them.

I ran the tests with PostgreSQL 18 and logical replication in the two directions.

## Several Leaders

Each region has its own leader, and they copy to each other:

```mermaid
flowchart LR
    U1["Users in Europe"] --> A["Leader 1"]
    U2["Users in Brazil"] --> B["Leader 2"]
    A <-->|"changes, later"| B
```

- **It is good for**: writing near the user, and continuing when the link between regions falls.
- **It also appears in** applications that work offline: each phone is a leader, and synchronizes later.

What happened in my test:

| Conflict | Result |
|---|---|
| The same row changed on both sides | each side with a different value, and only one line in the log |
| The same user name created on both sides | both accepted, and then the **replication stopped** |

In the second, the copy tried to insert, found the name already there and failed. It repeated the error every 5 seconds, and nothing written afterwards arrived. Somebody needs to solve it by hand.

A `UNIQUE`, a balance that cannot be negative and a numeric sequence only work **inside** each leader. If you need these rules, use [one leader](single-leader-replication).

## How to Solve Conflicts

From the simplest to the most complete:

1. **Avoid them.** Each piece of data has an owner: the users of Brazil only write in Brazil. It solves most cases.
2. **The last one wins.** Easy, and loses changes. With one clock 500 ms late, the most recent was lost in 50% of the pairs: see [Logical Clocks](logical-clocks-and-ordered-ids).
3. **Keep the two** and let the application or the user decide.
4. **Types that join by themselves**, the [CRDTs](crdts-counters-and-sets-that-merge). They are good for counters, sets and text.

None of them solves "do not sell the last item twice". That requires agreeing **before** answering.

## Without a Leader

In Cassandra and ScyllaDB, the client sends the write to several nodes at the same time. DynamoDB, despite the origin of the name, has a leader for each partition.

Three numbers define the behavior:

- **N**: how many copies exist.
- **W**: how many must confirm a write.
- **R**: how many are consulted in a read.

If **W + R > N**, at least one of the nodes read has the last confirmed write. It is called a *quorum*.

| N = 3 | Nodes that can fail | Read after a write |
|---|---|---|
| W = 2, R = 2 | 1 | finds the new one |
| W = 1, R = 1 | 2 | can find the old one |
| W = 3, R = 1 | 0 when writing, 2 when reading | finds the new one |

The good part: one slow or dead node does not disturb anybody, and there is no change of leader.

The quorum is not a guarantee of everything. Two writes at the same time still conflict, and a write that failed can remain in one of the nodes. For "only if it does not exist", Cassandra has `IF NOT EXISTS`, slower.

The nodes that lost a write receive it later in three ways: in the next read, through a note kept by another node, or in a complete comparison with [Merkle Trees](merkle-trees).

## Which One to Use

| Situation | Model |
|---|---|
| Almost everything | one leader |
| Works offline, or people editing together | several leaders, with CRDT |
| Writing in several regions, each piece of data with an owner | several leaders |
| Very high volume of writes, and an old value is accepted | without a leader |

## Trade-offs

- **Writing near the user** is fast, and the conflict appears after the "ok".
- **Without a leader** there is no failover, and there is work for the application.
- **Every rule about the whole** (unique, maximum, minimum) needs one place that decides.

## Interview Questions

- Two leaders accepted different values for the same row. What can happen?
- Why does `UNIQUE` not protect with two leaders?
- With N = 3, why does W = 2 and R = 2 find the last write?
- What is the simplest way to avoid conflicts between regions?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 6, "Replication", sections "Multi-Leader Replication" and "Leaderless Replication"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Shapiro, Preguiça, Baquero, Zawirski — "Conflict-Free Replicated Data Types" (INRIA / SSS 2011)](https://inria.hal.science/inria-00609399)
- [DeCandia et al., "Dynamo: Amazon's Highly Available Key-value Store" (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Ink & Switch — "Local-First Software: You Own Your Data, in Spite of the Cloud"](https://www.inkandswitch.com/local-first/)
