---
version: 1.0
updatedAt: 2026-12-23
title: "Gossip and Failure Detection with SWIM"
description: "How thousands of machines know who is alive without all of them talking to all. A simulation of the SWIM protocol: 2 messages per node, with 10 or 10,000 nodes, and indirect probes that reduce the false accusations from 190 to 8 per period."
difficulty: Advanced
readingTime: 7
tags:
  - Distributed Systems
  - Fault Tolerance
  - Scalability
  - Fundamentals
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
related:
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Consistent Hashing"
    slug: consistent-hashing
  - label: "Merkle Trees: Hash Trees for Efficient Verification and Anti-Entropy"
    slug: merkle-trees
---

## Overview

A cluster needs to know which machines are alive, to divide the data and send requests. There are two problems in this question: **noticing** that one died, and **telling** the others.

The direct solution is everybody sending "I am alive" to everybody. With 1,000 machines, that is almost 1 million messages per period. SWIM, published in 2002, does both with **about 2 messages per machine**, whatever the size of the cluster. Consul and other tools use it through the `memberlist` library.

## Noticing: Ask One at Random

At each period (1 second, for example), each member chooses **one** other at random and sends a `ping`.

1. It answered with an `ack`: fine.
2. It did not answer: ask **k** other members to try (`ping-req`).
3. None managed: the member is suspect.

```mermaid
sequenceDiagram
  participant A
  participant C
  participant B
  A->>B: ping
  Note over A,B: no answer in time
  A->>C: ping-req(B)
  C->>B: ping
  B-->>C: ack
  C-->>A: B is alive
```

It seems little to ask only one. But everybody does it, so each member is chosen, on average, once per period. I simulated it, counting the periods until **someone** notices a death:

| Members | First to notice | Messages per member | All to all |
|---|---|---|---|
| 10 | 1.56 periods | 2.5 | 9 |
| 100 | 1.63 | 2.1 | 99 |
| 1,000 | 1.59 | 2.0 | 999 |
| 10,000 | 1.60 | 2.0 | 9,999 |

Neither the time nor the load grows. The paper predicts `e / (e - 1)`, which is 1.58.

## Why Ask Others

A lost packet is not a death. Perhaps only the path between A and B is bad. In the simulation, with 1,000 **healthy** members, how many were accused in each period:

| Packet loss | Only ping | k = 1 | k = 3 |
|---|---|---|---|
| 1% | 20 | 0.8 | 0 |
| 5% | 98 | 18 | 0.6 |
| 10% | **190** | 66 | **8** |

With 10% of loss and 3 helpers, it cost 4.3 messages instead of 2, and only when the first ping failed.

## Telling: Gossip

Whoever finds out does not warn everybody. It attaches the news to the `ping` and `ack` messages it was already going to send. Whoever receives it does the same. The number of those who know almost doubles at each period:

| Members | Periods until everybody knows |
|---|---|
| 10 | 6.6 |
| 100 | 12.6 |
| 1,000 | 18.0 |
| 10,000 | 24.0 |

Ten times more machines cost 6 more periods. And it resists loss: with 10% of the messages lost, 1,000 members took 19.9 periods instead of 18. Telling 3 neighbors per period, instead of 1, it fell to 8.1.

The price is that, for some seconds, **different members have different lists**.

## Suspect Before Declaring Dead

Even with help, there are mistakes: a long GC pause looks like a death. So SWIM first spreads "B is **suspect**", and gives it time to defend itself. If B hears it, it answers "I am alive" with a larger **incarnation number**, which cancels the suspicion. Only B can increase its own number, so an old suspicion does not win over a new defense.

One case remains: when **the accuser** is the slow one. It does not process the answers in time and accuses healthy members. The Lifeguard extension, by HashiCorp, makes a member that suspects itself wait longer before accusing others.

## What Gossip Does Not Solve

- **Choosing a leader or guaranteeing only one owner.** Two members can have different lists at the same instant. For this, use consensus (Raft, etcd, ZooKeeper).
- **A divided network.** Each side declares the other dead and goes on. What to do next is a decision of the application.
- **Important data.** It is for the state of the cluster, small and that can be late.

A common design uses both: gossip to know who is alive among thousands, and consensus among 3 or 5 to decide.

## Trade-offs

- **Short period or few mistakes.** Detecting in 1 second means accusing more. Start with the default of the library.
- **Below some dozens of machines, there is no need.** A heartbeat in the database, or the platform itself (Kubernetes), is enough.
- **Encrypt and authenticate.** Whoever joins the gossip can declare the others dead.
- **Removed members can come back.** Keep the record of the death for a time, or an old message resurrects the member.
- **The simulation is simple.** Losses are independent and there are no slow machines. Real networks fail in groups.

## Interview Questions

- Why does the detection time in SWIM not grow with the cluster?
- What changes if you take out the `ping-req`?
- A member was declared dead by mistake. How does it come back?
- Why not use gossip to choose who processes a payment?

## References

- [Das, Gupta and Motivala, "SWIM: Scalable Weakly-consistent Infection-style Process Group Membership Protocol", DSN 2002](https://doi.org/10.1109/DSN.2002.1028914)
- [Dadgar, Phillips and Currey, "Lifeguard: Local Health Awareness for More Accurate Failure Detection", 2017](https://arxiv.org/abs/1707.00788)
- [HashiCorp memberlist](https://github.com/hashicorp/memberlist)
