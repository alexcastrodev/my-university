---
version: 1.1
updatedAt: 2026-12-24
title: "Logical Clocks and Ordered ID Generation"
description: "With one clock 500 ms late, the last write was lost in 50% of the cases. How to order events without trusting the time: Lamport clocks, version vectors, and one counter in one place."
difficulty: Advanced
readingTime: 5
tags:
  - Distributed Systems
  - Consistency
  - ID Generation
  - Ordering
prerequisites:
  - Linearizability
related:
  - label: "Distributed ID Generation"
    slug: distributed-id-generation
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: "Linearizability"
    slug: linearizability
  - label: "Multi-Leader and Leaderless Replication"
    slug: multi-leader-and-leaderless-replication
---

## Overview

Two servers save the time together with each change, and the largest time wins. It looks fair. With one of the clocks only 500 ms late, the last change was lost in **50.3%** of the cases, in a simulation with 10,000 pairs of writes.

The clocks of two machines are never equal. This lesson shows how to order events with numbers that count, and not with the time.

## "Before" Without a Clock

There are only two ways of knowing that A came before B:

- both happened on the **same machine**, in that order;
- B received a **message** from A, directly or through others.

If neither of these is true, the two are **concurrent**: neither knew about the other. There is no right order between them, even if the clocks show different times.

## The Lamport Clock

Each machine has a counter. It adds 1 for each event, sends the number in the messages, and, on receiving a larger one, jumps ahead of it:

```javascript
class LamportClock {
  time = 0;

  tick() {
    return ++this.time;
  }

  receive(remote) {
    this.time = Math.max(this.time, remote) + 1;
    return this.time;
  }
}
```

```mermaid
sequenceDiagram
    participant A as Orders
    participant B as Stock
    A->>A: 1, creates the order
    A->>B: 2, sends
    B->>B: 3, receives
    B->>B: 4, reserves
```

The guarantee: if A influenced B, the number of A is smaller. The time of day does not matter.

The opposite is **not** true. A third machine, without contact with the others, would have its first event with the number 1. This does not mean that it came before the reservation, with the number 4. They are concurrent.

For a complete order, break ties with the name of the machine. Everybody arrives at the same order, even if it is not the real one.

## Version Vectors: Discovering the Conflict

Lamport **hides** the concurrent. When you need to discover it, keep one counter for each machine:

| Version 1 | Version 2 | Conclusion |
|---|---|---|
| `{a: 2, b: 1}` | `{a: 1, b: 1}` | 1 is newer |
| `{a: 2, b: 1}` | `{a: 1, b: 2}` | **conflict**: neither knew about the other |

In the second line, "the largest wins" would lose a change without warning. With the vector, you can show the two to the user or join them. Some types of data join by themselves: see [CRDTs](crdts-counters-and-sets-that-merge).

The cost is keeping one number per machine with each piece of data.

## Which One to Use

| You need | Use |
|---|---|
| Sort by approximate date | the time, or a [UUID v7](distributed-id-generation) |
| Know that the effect comes after the cause | Lamport clock |
| Discover changes made at the same time | version vector |
| Know who arrived first, and decide now | **one counter in one place** |

The last line is the most common in real systems. "Who took the user name?" does not have an answer with Lamport: when you decide, a smaller number can still be on its way. Somebody central needs to decide: a `UNIQUE` or a sequence in the database, or [consensus](consensus-and-coordination-services).

If the time is really necessary, there is a mixture, called a **hybrid logical clock**: it uses the time and corrects it with a counter. CockroachDB and YugabyteDB use it.

## Trade-offs

- **The time** is easy to read, and lies in the order.
- **Lamport** is one number, and does not say what is concurrent.
- **Vectors** say everything, and grow with the number of machines.
- **One central counter** is the simplest and the strongest, and it is a point through which everybody passes.

## Interview Questions

- Why does "the largest time wins" lose changes?
- If event A has a smaller Lamport number than B, did A come first?
- What does a version vector discover that Lamport does not?
- Why does choosing the owner of a user name need a central decision?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 10, "Consistency and Consensus", section "ID Generators and Logical Clocks"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Leslie Lamport — "Time, Clocks, and the Ordering of Events in a Distributed System"](https://dl.acm.org/doi/10.1145/359545.359563)
- [Twitter Engineering — "Announcing Snowflake"](https://blog.twitter.com/engineering/en_us/a/2010/announcing-snowflake)
- [Tushar Deepak Chandra and Sam Toueg — "Unreliable Failure Detectors for Reliable Distributed Systems"](https://dl.acm.org/doi/10.1145/226643.226647)
- [Sandeep Kulkarni, Murat Demirbas, Deepak Madeppa, Bharadwaj Avva, and Marcelo Leone — "Logical Physical Clocks and Consistent Snapshots in Globally Distributed Databases"](https://cse.buffalo.edu/tech-reports/2014-04.pdf)
