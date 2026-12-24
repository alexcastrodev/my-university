---
version: 1.1
updatedAt: 2026-12-24
title: Stateless Services and Decoupling Compute from Data
description: "With the session in memory and 3 servers, only 33% of the requests recognized the user. And a limit of 100 requests let 300 pass. What cannot stay inside a server, and where to put it."
difficulty: Beginner
readingTime: 4
tags:
  - Fundamentals
  - Scalability
  - Distributed Systems
  - Fault Tolerance
prerequisites:
  - Basic client-server networking
related:
  - Horizontal vs. Vertical Scaling
  - Load Balancing Strategies
  - CAP Theorem
---

## Overview

The application works on your computer and on one server. You turn on two more, and the users complain that they are logged out all the time. I simulated it: login saved in memory, 3 servers, each request going to any one of them.

| | Expected | Happened |
|---|---|---|
| Requests that recognize the user | 100% | **33%** |
| Requests accepted with a limit of 100 | 100 | **300** |

Each server knows only what passed through it. A service **without state** does not keep anything important between one request and another. Then any server answers any request, and you can create, remove and update them at will.

## Where State Hides

| What | What goes wrong with several servers | Where to put it |
|---|---|---|
| Session | the user is logged out | Redis, database or signed token |
| Request limit | it multiplies by the servers | Redis |
| File sent by the user | exists on only one | object storage |
| Scheduled task | runs 3 times | database lock, or scheduler |
| Queue in memory | lost on updating | queue or table |
| WebSocket connection | the warning goes to the wrong server | Redis to warn among them |
| Cache | each one shows a different value | short deadline, or Redis |

The cache is the exception that can stay in memory, if being some seconds late does not cause harm. The test: **if I turn off this server now, is something lost or does it become wrong?**

```mermaid
flowchart LR
    L["Balancer"] --> A["Server 1"]
    L --> B["Server 2"]
    L --> C["Server 3"]
    A --> R[("Redis: sessions, limits")]
    B --> R
    C --> R
    A --> D[("Database")]
    B --> D
    C --> D
```

The state did not disappear. It moved to systems made to take care of it.

## Session: Two Options

**In Redis or in the database.** The cookie carries a random number, and the server looks it up. Leaving is deleting the row. It costs less than 1 ms.

**In a signed token (JWT).** The server only checks the signature, without consulting anything. But leaving is difficult: the token is valid until it expires. Use short deadlines, of minutes, and a second one to renew, which is checked in the database.

For a common site, the first is simpler and safer.

## The Task That Runs Three Times

The daily e-mail inside the application leaves once per server. In PostgreSQL, whoever gets the lock does it:

`SELECT pg_try_advisory_lock(42)`

If it answers `false`, another one is already doing it. Mark in the database that the day is done too, for the case of one starting after the other has finished.

## "Sticky" Sessions

The balancer can always send the same user to the same server. It solves the 33%, and brings back the problem on each update: that server turns off, and its users lose everything. Use it to improve a cache, and never to keep what matters.

## Turning Off Well

A server without state still has requests halfway. On receiving `SIGTERM`: stop accepting new ones, finish the current ones and close. Without this, each update breaks some requests.

## Trade-offs

- **State outside**: servers that can be exchanged, and one more trip through the network.
- **State in memory**: the fastest possible, and ties you to one machine.
- **Redis becomes essential**: if it falls, everybody is logged out. Give it a copy, or keep the sessions in the database.

## Interview Questions

- Why does a limit of 100 let 300 pass?
- How do you know whether something in memory is a problem?
- Why is it difficult to end the session of a JWT?
- What does a server need to do upon receiving `SIGTERM`?

## References

- Martin Fowler — [Software Architecture Guide](https://martinfowler.com/architecture/) (on separation of concerns as an architectural principle)
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd Edition (O'Reilly) — Chapter 1, "Reliable, Scalable, and Maintainable Applications"
- [The Twelve-Factor App — VI. Processes](https://12factor.net/processes) (execute the app as one or more stateless processes)
- [AWS Well-Architected Framework — Reliability Pillar](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html)
