---
version: 1.1
updatedAt: 2026-12-24
title: "Single-Leader Replication"
description: "The primary confirmed 59,168 payments and died. The replica that took its place had 58,941. What asynchronous replication loses, what the synchronous one costs, and why the old primary is dangerous when it returns."
difficulty: Intermediate
readingTime: 6
tags: [Replication, Distributed Systems, Consistency Models, Fault Tolerance]
prerequisites: ["CAP Theorem"]
related:
  - {label: "CAP Theorem", slug: cap-theorem}
  - {label: "Consensus and Coordination Services", slug: consensus-and-coordination-services}
  - {label: "Multi-Leader and Leaderless Replication", slug: multi-leader-and-leaderless-replication}
---

## Overview

I killed a PostgreSQL primary in the middle of a load of payments. It had confirmed **59,168** to the clients. The replica that took its place had **58,941**. 227 people received "payment confirmed", and the payment does not exist.

Nothing was broken: it is the default configuration. This lesson shows how one primary copies data to the replicas and what you choose when configuring it.

I ran the test with PostgreSQL 18 and a delay of 20 ms in each direction between the two servers.

## How It Works

1. Every write goes to the **leader** (or primary).
2. The leader sends its log of changes to the **followers** (or replicas).
3. Each follower applies the changes in the same order.

Reads can go to any of them. As only one server receives writes, there is no conflict between two writes. PostgreSQL, MySQL, MongoDB and each Kafka partition work this way.

It increases reading capacity and protects from the loss of a machine. It does **not** increase writing capacity: for that, see [Sharding](sharding-strategies-rebalancing-and-secondary-indexes).

## Waiting for the Replica or Not

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader
    participant F as Replica
    C->>L: pay
    L->>L: saves
    L-->>C: ok, if asynchronous
    L->>F: sends the change
    F-->>L: received
    L-->>C: ok, if synchronous
```

| | Asynchronous (default) | Synchronous |
|---|---|---|
| Middle time of a write | 0.4 ms | 84 ms |
| Confirmed, before the crash | 59,168 | 264 |
| Lost when changing server | **227** | **0** |
| With the replica stopped | continues | **the write waits, without an end** |

The synchronous one waited for the trip through the network, and sometimes for two. Between servers in the same city, a trip takes about 1 ms and the difference is small. Between continents, it is what the table shows, or worse.

See the last line: with only one synchronous replica, its fall stops the writes. Use two, and wait for any one of them:

```sql
ALTER SYSTEM SET synchronous_standby_names = 'ANY 1 (s1, s2)';
SELECT pg_reload_conf();
```

You can also choose per transaction: `SET LOCAL synchronous_commit = off` for what can be lost, such as a page view.

## Changing the Leader

When the leader dies, a replica takes its place. This is called **failover**, and it has three dangers:

**1. Losing the last writes**, as in the test.

**2. Two leaders.** I turned the old one on again. It accepted a write, and the new one too. From then on, they are two different databases. This is called *split brain*. The old one must be prevented from returning by itself, or return as a replica.

**3. False alarm.** Nobody can distinguish a dead server from a slow one. With a short limit, an overloaded leader is replaced in the worst moment.

Do not write this automation. Use Patroni, the service of your cloud, or a database with [consensus](consensus-and-coordination-services). And test the change before needing it.

## The Replica Is Late

The replica receives the change a little later. Three strange things can happen to the user:

| What the user sees | Solution |
|---|---|
| They comment, and the comment does not appear | read from the leader for some seconds after writing |
| The comment appears and, on reloading, disappears | always read from the same replica |
| The answer appears before the question | keep the two in the same shard |

The details and the measurements are in [Read/Write Splitting](read-write-splitting-and-cqrs-lite).

## What Travels in the Log

- **Physical**: the bytes of the disk. Simple and complete, and requires the same version on both sides.
- **Logical**: "row 7 changed to this". It works between different versions, so it is useful for updating the database with little downtime. It is also the base of [CDC](change-data-capture).

Old systems sent the SQL command itself. With `now()` or `random()`, each replica had a different value.

## Trade-offs

- **Asynchronous** is fast, and loses the last writes in a crash.
- **Synchronous** does not lose, and depends on the replica and on the network.
- **A replica is not a backup.** A `DELETE` without `WHERE` arrives there in milliseconds.

## Interview Questions

- How can a payment confirmed to the client disappear?
- What happens to the writes if the only synchronous replica falls?
- What is split brain, and how do you avoid it?
- Why does adding replicas not help who writes a lot?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 6, "Replication", section "Single-Leader Replication"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [PostgreSQL Documentation — Log-Shipping Standby Servers and Streaming Replication](https://www.postgresql.org/docs/current/warm-standby.html)
- [PostgreSQL Documentation — Logical Replication](https://www.postgresql.org/docs/current/logical-replication.html)
- [MySQL 8.4 Reference Manual — Replication Formats (statement-based vs. row-based)](https://dev.mysql.com/doc/refman/8.4/en/replication-formats.html)
