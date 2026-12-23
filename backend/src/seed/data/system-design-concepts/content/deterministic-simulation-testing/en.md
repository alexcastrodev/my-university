---
version: 1.0
updatedAt: 2026-12-23
title: "Deterministic Simulation Testing"
description: "A bug that only appears if the server crashes between two lines. A simulator of 40 lines, with a fake clock and a seed, tested 1,029 hours of operation in 1.2 seconds, found the bug, and repeats it identically as many times as you want."
difficulty: Advanced
readingTime: 7
tags:
  - Distributed Systems
  - Testing
  - Correctness
  - Fault Tolerance
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
related:
  - label: "Checking Designs with TLA+"
    slug: checking-designs-with-tla-plus
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
  - label: "Chaos Engineering"
    slug: chaos-engineering
  - label: "Byzantine Faults and System Models"
    slug: byzantine-faults-and-system-models
---

## Overview

Bugs of distributed systems depend on the order: the message that arrived late, the crash at the wrong instant. In an ordinary test they appear once every thousand runs, and disappear when you try to look.

**Deterministic simulation** removes the chance. The code runs in a single thread, with a fake clock, a fake network and a fake disk, and all the randomness comes from **one seed**. The same seed gives exactly the same history. FoundationDB was developed like this, and estimates to have run the equivalent of a trillion CPU-hours. TigerBeetle runs its simulator 24 hours a day on 1,024 cores.

## The Code with the Bug

An account receives credits by messages that can be repeated. The already-seen ids avoid crediting twice:

```java
void handle(int id, long amount) {
    if (disk.seen.contains(id)) return;
    disk.balance += amount;
    // and if the server crashes here?
    disk.seen.add(id);
}
```

The unit tests pass, including the one that sends the same message twice.

## The Simulator

It is a queue of events ordered by time. "Waiting 1 second" is moving the clock forward:

```java
class Sim {
    final Random rnd;                       // the only source of randomness
    final PriorityQueue<Event> queue = new PriorityQueue<>();
    long now, seq;

    Sim(long seed) { rnd = new Random(seed); }

    void after(long ms, Runnable action) { queue.add(new Event(now + ms, seq++, action)); }

    void run() {
        while (!queue.isEmpty()) {
            var e = queue.poll();
            now = e.at();
            e.action().run();
        }
    }
}
```

The `seq` breaks ties: without it, two events at the same instant could change order. On top of this, a network that delays from 1 to 50 ms and loses 5% of the messages, a client that repeats after 1 second, and a server that crashes with a probability of 0.1% per message and comes back in 500 ms.

## The Rule and the Result

Each seed is a different history. At the end, a rule needs to be true: **5 transfers of 100 give a balance of 500.**

| Version | Seeds | Failures | Simulated time | Real time |
|---|---|---|---|---|
| with the bug | 100,000 | **548** | 103 h | 0.14 s |
| with the bug, without crashes | 100,000 | 0 | 103 h | 0.08 s |
| corrected | 1,000,000 | 0 | **1,029 h** | **1.2 s** |

The second row matters: without injecting crashes, the bug **does not exist**. The simulator only finds failures of the types you put in it.

## The Failure Becomes a Story

Looking for the smallest case, seed 1360 fails with a single transfer. Running it with the log turned on:

```
   808 ms  client sends 0
   836 ms  server receives 0
   836 ms  SERVER CRASHES, balance on disk 100
  1336 ms  server comes back
  1808 ms  deadline of 0, client sends 0
  1827 ms  server receives 0
  1827 ms  balance 200                      <- expected 100
```

I ran it twice, and the two logs were identical. You can put a breakpoint, add logs, correct it, and run **the same** seed to check. It then becomes a regression test.

The correction is saving the balance and the id **in the same transaction**, so that there is no instant between the two.

## What It Demands from the Code

Everything that varies needs to come from outside:

| Instead of | Receive |
|---|---|
| `System.currentTimeMillis()`, `Thread.sleep` | a clock |
| `new Random()`, `UUID.randomUUID()` | a generator with the seed |
| socket, HTTP client | a network interface |
| file, database | a storage interface |
| threads | tasks in the queue of the simulator |

And there are hidden sources: the order of a `HashMap` with objects that use the default `hashCode`, or parallel streams. To check, run each seed twice and compare the logs.

This is why it is easier to be born like this than to adapt. In an existing system, start with a piece: the state machine of the payment, the client with retries.

## Who Does What

| Technique | Tests | Finds |
|---|---|---|
| **TLA+** | the design | all the orders, in a small model |
| **Simulation** | your real code | rare orders, repeatable |
| **Jepsen** | the finished system, from outside | what the database does not deliver of what it promises |
| **Chaos engineering** | production | what is missing in the operation |

Jepsen turns on a real cluster, cuts the network, records the operations and checks whether the history is possible. It does not need the source code, and has found errors in many well-known databases. In exchange, a failure may not repeat.

## Trade-offs

- **The simulator can be wrong.** If your fake disk never loses a write, you will not discover that a `fsync` is missing. Complement it with tests on the real thing.
- **The external dependencies stay out.** You simulate how you think PostgreSQL behaves, not PostgreSQL.
- **Without a good rule, nothing is found.** "It did not throw an exception" is weak. Look for sums that must match, and things that can never happen.
- **A million seeds without a failure is not proof.** It is a lot of evidence for those types of failure.
- **For a CRUD with a database, it is too much.** The transaction already does the difficult part.

## Interview Questions

- Why does a deterministic simulation use a single thread, if the real system uses many?
- A test fails once every 500 runs in the CI. What would you change to be able to repeat it?
- What does the simulation find that TLA+ does not, and the opposite?
- Which rule would you check at the end of the simulation of a stock control?

## References

- [Zhou et al., "FoundationDB: A Distributed Unbundled Transactional Key Value Store", SIGMOD 2021](https://doi.org/10.1145/3448016.3457559)
- [FoundationDB: Simulation and Testing](https://apple.github.io/foundationdb/testing.html)
- [TigerBeetle: Safety](https://docs.tigerbeetle.com/concepts/safety/)
- [Jepsen: Analyses](https://jepsen.io/analyses)
