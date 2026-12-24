---
version: 1.1
updatedAt: 2026-12-24
title: Consensus and Coordination Services
description: "With one of three nodes alive, etcd refused to write. And a lock from it did not prevent two servers from writing together, until the storage checked a number. How a majority decides, and what to use etcd for."
difficulty: Advanced
readingTime: 6
tags:
  - Distributed Systems
  - Consensus
  - Fault Tolerance
  - Coordination
prerequisites:
  - Database replication basics
  - Quorum reads/writes
  - CAP Theorem
related:
  - label: CAP Theorem
    slug: cap-theorem
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - Linearizability
  - Two-Phase Commit
---

## Overview

I took a lock in etcd, which exists exactly for this. Server A froze, the lock expired, server B took it and wrote. Then A returned and **wrote on top**. The lock worked as documented, and even so two servers wrote.

This lesson shows how several machines agree on something, what a lock from them guarantees, and the small check that is missing.

I ran the tests with etcd 3.5 and three nodes.

## The Majority Decides

**Consensus** is several machines agreeing on one value, even if some fail. The rule is simple: a decision is valid when the **majority** accepts it. Two different majorities always have one node in common, so two contrary decisions cannot both pass.

| Nodes | Majority | How many can fail |
|---|---|---|
| 2 | 2 | 0 |
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |

Four nodes are not better than three. Use 3 or 5.

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader
    participant A as Node 2
    participant B as Node 3
    C->>L: write x
    L->>A: write x
    L->>B: write x
    A-->>L: saved
    Note over L: 2 of 3: decided
    L-->>C: ok
```

One node is the **leader** and receives the writes. If it disappears, the others vote for another. The most used algorithm is **Raft**.

| Test | Result |
|---|---|
| Write with everything working | 0.9 ms, on the same machine |
| The leader was isolated | the majority wrote again between 0.8 and 1.1 s later |
| Two of the three nodes stopped, write | error |
| Two of the three stopped, normal read | error |
| Two of the three stopped, read accepting old data | answered |

Without a majority, it prefers to stop. More nodes do not make writing faster: the leader needs to wait for more answers.

## You Do Not Write This

Raft is difficult to implement correctly. Use a ready-made service: **etcd**, **ZooKeeper** or **Consul**. Kubernetes keeps all of its state in etcd.

They are good for small and important information:

- Who is the leader.
- Which servers are alive.
- Locks between machines.
- Configuration that everybody needs to see at the same time.

They are not good for the data of the application. The recommended limit of etcd is 8 GB.

## A Lock Alone Is Not Enough

A lock between machines has a deadline. Without it, a server that dies would keep the lock forever. In the test, with 2 seconds, B was able to take it 2.3 seconds later.

The problem is A being alive and slow. It does not know that it lost the lock.

| Storage | A, which returned late |
|---|---|
| Accepts any write | **wrote on top of B** |
| Checks the number of the lock | was refused |

In etcd, each change receives a number that only grows (`revision`). A had 204 and B had 206. Send the number together with the write, and the storage refuses the smaller ones:

```sql
UPDATE files SET content = $1, lock_number = $2
WHERE id = $3 AND lock_number <= $2;
```

If it changed zero rows, somebody newer has already passed. This is called a *fencing token*.

If the storage does not know how to check, treat the lock as something that **reduces** duplicate work, and not as something that prevents it.

## You May Not Need It

If the whole system uses one PostgreSQL, it already is the central point. An advisory lock (`pg_advisory_lock`) or a row with a deadline solves most cases, without another system to take care of.

In Kubernetes, use the `Lease` object to choose a leader: it already uses the etcd that is there.

## Trade-offs

- **It never decides two things**, and stops without a majority.
- **Put the nodes in different places.** Three nodes on the same machine fail together.
- **Between distant regions**, each write waits for the trip of the network.
- **A short deadline** discovers a failure early, and changes the leader for any slowness.

## Interview Questions

- Why do four nodes not tolerate more failures than three?
- What happens to etcd with only one of three nodes alive?
- How can two servers write together, even with a lock?
- What is a fencing token, and who checks it?

## References

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Chapter 10, "Consistency and Consensus", sections "Consensus" and "Coordination Services"
- Diego Ongaro and John Ousterhout, ["In Search of an Understandable Consensus Algorithm"](https://raft.github.io/raft.pdf) (Raft paper, USENIX ATC 2014)
- [etcd Documentation — Why etcd](https://etcd.io/docs/v3.5/learning/why/)
- [Apache ZooKeeper — ZooKeeper Recipes and Solutions](https://zookeeper.apache.org/doc/r3.9.4/recipes.html) (locks, leader election)
- [Kubernetes Documentation — Operating etcd clusters for Kubernetes](https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/)
