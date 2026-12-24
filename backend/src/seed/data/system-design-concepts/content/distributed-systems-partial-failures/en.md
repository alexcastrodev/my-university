---
version: 1.1
updatedAt: 2026-12-24
title: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
description: "The client saw 100 errors, and the server made 100 payments. Why a timeout says nothing about what happened, why a frozen server is worse than a dead one, and why the clock cannot decide who came first."
difficulty: Intermediate
readingTime: 6
tags:
  - Distributed Systems
  - Fundamentals
  - Fault Tolerance
  - Consistency Models
prerequisites:
  - Basic client-server networking
  - What a network partition is
  - Garbage collection basics
related:
  - CAP Theorem
  - Consensus and Coordination Services
  - Distributed ID Generation
---

## Overview

I sent 100 payment requests with a limit of 300 ms. The service took 500 ms. The client saw **100 errors**. The server made **100 payments**.

On one computer, a function returns or it fails. Between two computers there is a third case: **you do not know**. This lesson shows the three sources of this doubt: the network, the clock and the pauses.

I ran the tests with Node.js 24 in containers.

## The Network: Slow or Dead?

When no answer arrives, there are several explanations: the request was lost, the server went down, it is slow, or it did everything and the answer was lost. From the outside, all are equal.

| State of the server | What the client sees |
|---|---|
| The process ended, and the machine is alive | refused in 2 ms |
| The process is frozen | nothing: it was still waiting after 20 s |
| Frozen, with a time limit of 1 s | an error after 1 s |

A dead server is easy: the machine itself answers that there is nobody there. The frozen one accepts the connection and never answers. **Without a time limit, your request waits together with it.**

Three rules follow from this:

1. **Every call through the network needs a time limit.** Many libraries come without one.
2. **An error by time does not mean that it did not happen.** Before repeating, make sure that the operation can run twice: see [Idempotency](idempotency).
3. **There is no perfect limit.** A short one takes a slow server for a dead one. A long one takes time to notice the dead one.

## The Clock

Each machine has two clocks:

| | What it is for | Example |
|---|---|---|
| Calendar clock | show the date to people | `Date.now()`, `System.currentTimeMillis()` |
| Monotonic clock | measure how much time passed | `performance.now()`, `System.nanoTime()` |

The calendar clock is adjusted by the network, and it can **go back**. Measuring duration with it can give a negative number.

And the clocks of two machines are never equal. I simulated two users changing the same piece of data, one up to 1 second after the other, with the rule "the largest time wins":

| One clock late by | Last write lost |
|---|---|
| 0 ms | 0% |
| 50 ms | 5.2% |
| 500 ms | 50.3% |

Nobody receives an error. The change simply disappears. To know what came first, use a number that grows: see [Logical Clocks and Ordered IDs](logical-clocks-and-ordered-ids).

## The Pauses

A process can stop for seconds without knowing: garbage collection, a virtual machine that was moved, a computer without memory. When it returns, for it no time has passed.

```mermaid
sequenceDiagram
    participant A as Server A
    participant S as Storage
    participant B as Server B
    A->>A: checks: the lock is mine
    Note over A: frozen for 3 s
    Note over B: the lock expired
    B->>S: takes the lock and writes
    A->>S: writes too
```

In my test, the process checked the deadline of 2 seconds and it was valid. It froze for 3 seconds in the next line. When it was going to write, the deadline had already passed. Checking again right before does not solve it: the pause can happen after the check.

The solution is in the one who **receives** the write. Each time someone takes the lock, they receive a larger number. The storage refuses a number smaller than the last one seen. It is called a *fencing token*, and it appears in [Consensus and Coordination Services](consensus-and-coordination-services).

## Trade-offs

- **A short time limit** discovers failures early, and creates false alarms.
- **Asking several** and trusting the majority is safer than trusting one, and slower.
- **On one machine, almost none of this exists.** Before dividing the system, see if one larger server is enough.

## Interview Questions

- What can have happened when a request exceeds the time limit?
- Why is a frozen server worse than a dead one?
- Which clock do you use to measure how long a function took, and why?
- Why does checking the lock again before writing not solve the problem of the pause?

## References

- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/), 2nd Edition (O'Reilly, 2024) — Chapter 9, "The Trouble with Distributed Systems"
- Google Research, ["Spanner: Google's Globally-Distributed Database"](https://research.google/pubs/spanner-googles-globally-distributed-database/) (OSDI 2012) — the TrueTime API
- [AWS — Amazon Time Sync Service](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/set-time.html) — current cloud-provider clock-sync guidance
- [Java Platform — Understanding G1 GC pause times](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-g1-garbage-collector1.html)
