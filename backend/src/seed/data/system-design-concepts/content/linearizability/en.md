---
version: 1.1
updatedAt: 2026-12-24
title: "Linearizability"
description: "After a write ended, one etcd node still answered the old value. What it means for a system to behave as if there were only one copy, how it differs from serializable, and when it is worth paying for."
difficulty: Advanced
readingTime: 5
tags:
  - Consistency Models
  - Distributed Systems
  - Replication
  - Consensus
prerequisites:
  - CAP Theorem
related:
  - label: "CAP Theorem"
    slug: cap-theorem
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Single-Leader Replication"
    slug: single-leader-replication
  - label: "Transactions: ACID and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "Logical Clocks and Ordered IDs"
    slug: logical-clocks-and-ordered-ids
---

## Overview

I wrote `new` in etcd and received the confirmation. Next, one of the nodes, asked with the quick option, answered `old`. With the normal option, the same node **refused** to answer. The difference between the two options is called linearizability.

A system is linearizable when it behaves as if there were **only one copy** of the data. After a write ends, nobody sees the old value any more, at any node.

I ran the tests with etcd 3.5 and PostgreSQL 18.

## The Rule

```mermaid
sequenceDiagram
    participant A as Ana
    participant S as System
    participant B as Bia
    A->>S: write new
    S-->>A: ok
    B->>S: read
    S-->>B: new, always
```

- **The write ended before the read started**: the read must see the new value.
- **The two happened at the same time**: any of the two values is accepted.
- **Somebody already saw the new one**: nobody else can see the old one afterwards.

The third is the one that people forget. Bia updates the page and sees the final score of the game. Carlos updates it later and sees the game still going on. The data will arrive, but the system went back in time.

## Where It Fails Without Anybody Noticing

| Where I read, right after writing | Result |
|---|---|
| etcd, normal read | the new value, or an error if isolated |
| etcd, isolated node, option `serializable` | the old value |
| PostgreSQL, read from the replica | in 472 of 500, the new row was not there |
| PostgreSQL, read from the primary | the new value |

A database with one primary is linearizable only if you **read from the primary**. A cache in front of it also breaks the rule.

In Cassandra, even `QUORUM` does not guarantee this in all cases. Use a lightweight transaction (`IF`).

## It Is Not the Same as Serializable

The names are similar, and the ideas are different:

| | Linearizable | Serializable |
|---|---|---|
| About | one piece of data | transactions with several |
| Promises | the read is recent | the result is the same as running one at a time |
| Protects from | old values | wrong combinations, such as in [the doctors' shift](transactions-acid-and-isolation-levels) |

A database can be serializable and answer old data. The two together are called *strict serializability*, and Spanner offers it.

One detail confuses more: in etcd, the option called `serializable` is precisely the one that accepts old data.

## When You Need It

- **Lock and leader**: two servers cannot think that they won.
- **Unique value**: user name, coupon that can be used once.
- **Do not sell what does not exist**: the last item in stock.
- **Two paths for the same information**: you save a photo and send a message. If the message arrives first and the reading of the photo is from a late replica, the photo "does not exist".

For the unique value, a `UNIQUE` in the primary already solves it.

You do not need it for a feed, counters, search and reports.

## The Price

To be sure of the last value, the node needs to talk to others before answering. This costs one trip through the network in each operation, and stops when there is no majority. It is the choice of the [CAP theorem](cap-theorem).

Between continents, a trip takes more than 100 ms. That is why distributed databases let you choose the level in each read.

## Trade-offs

- **It simplifies the code**: you do not need to think about old copies.
- **It is slower**, and stops in a network failure.
- **Use it in the few pieces of data that need it**, and accept some delay in the rest.

## Interview Questions

- A write ended and another user still sees the old value. Is it linearizable?
- What is the difference between linearizable and serializable?
- Why does reading from a replica break the rule?
- Name two situations in which an old value causes real damage.

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 10, "Consistency and Consensus", section "Linearizability"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Herlihy and Wing — "Linearizability: A Correctness Condition for Concurrent Objects" (ACM TOPLAS 1990)](https://dl.acm.org/doi/10.1145/78969.78972)
- [Gilbert and Lynch — "Brewer's Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services"](https://groups.csail.mit.edu/tds/papers/Gilbert/Brewer2.pdf)
- [Martin Kleppmann — "Please stop calling databases CP or AP"](https://martin.kleppmann.com/2015/05/11/please-stop-calling-databases-cp-or-ap.html)
- [Apache ZooKeeper Programmer's Guide — Consistency Guarantees](https://zookeeper.apache.org/doc/r3.9.4/zookeeperProgrammers.html#ch_zkGuarantees)
- [etcd Documentation — Consistency](https://etcd.io/docs/v3.5/learning/api_guarantees/)
- [Google Cloud Spanner Documentation — TrueTime and External Consistency](https://cloud.google.com/spanner/docs/true-time-external-consistency)
