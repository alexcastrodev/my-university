---
version: 1.1
updatedAt: 2026-12-24
title: "Byzantine Faults and System Models"
description: "Two swapped numbers in a message passed the check of TCP, and CRC32 caught them. When a computer lies instead of stopping, how many are needed to discover it, and why you probably do not need that."
difficulty: Advanced
readingTime: 5
tags:
  - Distributed Systems
  - Fault Tolerance
  - Consensus
  - Formal Methods
prerequisites:
  - The Trouble with Distributed Systems
related:
  - label: "The Trouble with Distributed Systems"
    slug: distributed-systems-partial-failures
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "CAP Theorem"
    slug: cap-theorem
---

## Overview

This message left one computer and arrived altered at the other:

| | Text |
|---|---|
| Sent | `amount A: 10; amount B: 99` |
| Received | `amount A: 99; amount B: 10` |

I calculated the checksum that TCP uses: **the same** in both. It adds up pieces of 16 bits, and a sum does not change with the order. CRC32 gave different numbers, and would have caught it.

Most systems assume that a computer works or stops. This one did neither: it gave a wrong answer with the appearance of a right one. This is a **Byzantine fault**.

## Decide What Can Go Wrong

Every algorithm works under certain assumptions. This is the **system model**, and has two parts.

**How the nodes fail:**

| Model | What happens | Nodes to tolerate 1 fault |
|---|---|---|
| Stops and does not return | turned off forever | |
| Stops and returns | loses the memory, keeps the disk | **3** |
| Byzantine | anything, including lying | **4** |

**How time behaves:** in a real network, a message *almost always* arrives quickly, and sometimes takes very long. Good algorithms use time only to **make progress**. If a delay happens, they stop for a while, and never give a wrong answer.

Raft, PostgreSQL, Kafka and etcd use "stops and returns" with a network that sometimes delays.

## Why 4 and Not 3

One general gives an order: attack or retreat. The others tell each other what they heard, and follow the majority. One of them is a traitor. I simulated it 20 thousand times:

| Generals | A loyal one disobeyed a loyal chief |
|---|---|
| 3 | **16.4%** |
| 4 | **0%** |

```mermaid
flowchart LR
    C["Loyal chief: attack"] --> A["Loyal"]
    C --> T["Traitor"]
    T -->|"he told me to retreat"| A
```

With 3, the loyal one hears "attack" from one and "retreat" from the other, and has no way to know who lies. With 4, there is a third opinion.

The rule: to tolerate `f` liars, `3f + 1` nodes. For those that only stop, `2f + 1` is enough.

## You Probably Do Not Need This

Within a company, the servers are yours. If one lies, it was usually a programming error, and then **all** have the same error and lie together. Having 4 copies does not help.

Byzantine algorithms make sense when the participants do not trust each other: public blockchains, or several companies keeping the same record. Aircraft use related ideas, with computers of different designs.

## What You Do Need

Small protections against lies by accident, which cost little:

- **Your own check on the data.** Store the SHA-256 of a file, and check on reading. PostgreSQL 18 already comes with `data_checksums` turned on.
- **TLS on every connection.** Besides the secret, it detects any alteration on the way.
- **Validate what arrives**, even from your own service. A negative quantity should not pass.
- **Do not trust the clock** of the user, nor the price that comes from the browser.
- **Compare from time to time**: the sum of the balances with the sum of the transactions. It finds what no other check found.

And **reboot when in doubt**: a program that finds an impossible state should stop. Stopping is a fault that the others know how to deal with.

## How to Test

Reading the code does not find these cases. There are three ways: describe the algorithm in TLA+ and let the computer try all the orders, simulate failures of network and disk with a fixed seed, as FoundationDB does, or attack the real system, as Jepsen does.

If you use a ready database, see whether there is a Jepsen report for it.

## Trade-offs

- **Assuming that nodes only stop**: simpler, faster and right for almost everybody.
- **Tolerating lies**: more nodes and many more messages.
- **Checksums**: cost little processing, and find the accident, not the attacker. Against an attacker, use a signature.

## Interview Questions

- Why did the TCP check not notice the swap?
- Why do 3 generals not solve it with one traitor?
- Why do 4 copies of the same program not protect from an error in it?
- What low-cost protections would you use in any system?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 9, "The Trouble with Distributed Systems", sections "Knowledge, Truth, and Lies", "System Model and Reality", and "Formal Methods and Randomized Testing"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Leslie Lamport, Robert Shostak, and Marshall Pease — "The Byzantine Generals Problem" (ACM TOPLAS 1982)](https://dl.acm.org/doi/10.1145/357172.357176)
- [Miguel Castro and Barbara Liskov — "Practical Byzantine Fault Tolerance" (OSDI 1999)](https://www.usenix.org/conference/osdi-99/practical-byzantine-fault-tolerance)
- [Leslie Lamport — "My TLA+ Home Page"](https://lamport.azurewebsites.net/tla/tla.html)
- [Jepsen — Distributed Systems Safety Research](https://jepsen.io/)
- [FoundationDB — "Simulation and Testing"](https://apple.github.io/foundationdb/testing.html)
- [TigerBeetle — "Simulation Testing for Liveness"](https://tigerbeetle.com/blog/2023-07-06-simulation-testing-for-liveness/)
