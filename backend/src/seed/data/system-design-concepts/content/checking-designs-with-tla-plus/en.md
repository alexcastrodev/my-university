---
version: 1.0
updatedAt: 2026-12-23
title: "Checking Designs with TLA+"
description: "Describe a design and let a program try every possible order of events. A lock with expiration is modeled in 20 lines, the checker finds the sequence that overwrites newer data in under a second, and then confirms the fix."
difficulty: Advanced
readingTime: 8
tags:
  - Distributed Systems
  - Formal Methods
  - Concurrency
  - Correctness
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
related:
  - label: "Application-Level Locks for External-I/O Critical Sections"
    slug: application-level-locks-for-external-io-critical-sections
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Linearizability"
    slug: linearizability
---

## Overview

Some bugs only appear when five things happen in one exact order. No test tries this order, and no reviewer imagines it. **TLA+** is a language to describe a design, and **TLC** is a program that tries **all** the orders and shows the shortest one that breaks a rule. It checks the idea, before the code exists.

Amazon's engineers reported in 2015 that they used TLA+ in 10 large systems, such as S3 and DynamoDB, and that it added value in every one. One of the DynamoDB bugs required a sequence of 35 steps. According to them, engineers with no previous experience obtained useful results in 2 to 3 weeks.

## The Design to Check

A lock with an expiration time, the pattern of Redis and of many schedulers. A process takes the lock, does the work, and writes the result. If it dies, the lock expires and another takes over.

The rule that we want: **the stored data never goes back to an older version.**

## Describing the System

A specification has the variables, the initial state, and the steps that can happen. Each lock receives an increasing number (`last`), and `held` keeps the number that each process **believes** it has.

```tla
Init == /\ holder = None /\ last = 0 /\ stored = 0
        /\ held = [c \in Clients |-> 0]

Acquire(c) == /\ holder = None /\ held[c] = 0 /\ last < MaxToken
              /\ last' = last + 1
              /\ holder' = c
              /\ held' = [held EXCEPT ![c] = last + 1]
              /\ UNCHANGED stored

Expire == /\ holder # None
          /\ holder' = None                 \* the process is not told
          /\ UNCHANGED <<last, held, stored>>

Write(c) == /\ held[c] # 0
            /\ stored' = IF Fencing /\ held[c] < stored THEN stored ELSE held[c]
            /\ held' = [held EXCEPT ![c] = 0]
            /\ holder' = IF holder = c THEN None ELSE holder
            /\ UNCHANGED last

Next == Expire \/ \E c \in Clients : Acquire(c) \/ Write(c)
Spec == Init /\ [][Next]_vars

NeverGoesBack == [][stored' >= stored]_stored
```

How to read it:

- `/\` is "and", `\/` is "or", `#` is "different".
- `last'`, with the apostrophe, is the value in the **next** state.
- `Next` lists everything that can happen. The order is not written anywhere: TLC tries all of them.
- `Expire` can happen at any moment. That is the heart of the model: a garbage collection pause or a slow network do not ask for permission.

## The Answer of TLC

With two processes and `Fencing = FALSE`, in less than one second:

```
Error: Action property NeverGoesBack is violated.
State 2: <Acquire(a)>   holder = a      held = (a :> 1 @@ b :> 0)   stored = 0
State 3: <Expire>       holder = None   held = (a :> 1 @@ b :> 0)   stored = 0
State 4: <Acquire(b)>   holder = b      held = (a :> 1 @@ b :> 2)   stored = 0
State 5: <Write(b)>     holder = None   held = (a :> 1 @@ b :> 0)   stored = 2
State 6: <Write(a)>     holder = None   held = (a :> 0 @@ b :> 0)   stored = 1
```

Process `a` took the lock and paused. The lock expired, `b` took it and wrote version 2. Then `a` woke up and wrote version 1 over it. Nobody did anything wrong: the design allows it.

## Checking the Fix

With `Fencing = TRUE`, the storage refuses a number smaller than the last one it saw. This is the **fencing token** (see `application-level-locks-for-external-io-critical-sections`).

```
Model checking completed. No error has been found.
67 states generated, 34 distinct states found, 0 states left on queue.
```

With 3 processes and 8 locks, there are 1,485 distinct states, also with no error and also in less than a second. The `0 states left on queue` is what separates this from a test: within these limits, there is no order left to try.

## Running It

The tool is a single file, `tla2tools.jar`, and needs only Java:

```
java -cp tla2tools.jar tlc2.TLC -config Lease.cfg Lease.tla
```

```
SPECIFICATION Spec
PROPERTY NeverGoesBack
CHECK_DEADLOCK FALSE
CONSTANTS
  Clients = {a, b}
  None = None
  MaxToken = 3
  Fencing = FALSE
```

There is an extension for VS Code. **PlusCal** is an alternative syntax, closer to common code, which is translated to TLA+.

## When It Is Worth It

- A protocol of your own: locks, leader election, replication, migration without downtime.
- A state machine with money: payment, refund and cancellation arriving at the same time.
- A design that already failed twice for a reason that nobody foresaw.

For a CRUD, a common test is enough.

## Trade-offs

- **It checks the design, not the code.** The implementation can still be wrong. Use the traces found by TLC as ideas for tests.
- **It is limited to small sizes.** The states grow very fast. In practice, many design errors already appear with 2 or 3 processes.
- **A wrong model gives false security.** If you forget `Expire`, everything passes. Always break the design on purpose, to see TLC complain.
- **It does not measure performance.** A correct design can still collapse under load (see `metastable-failures-and-load-shedding`).
- **The notation scares at first.** Half of the gain comes from writing down, without ambiguity, what can happen.

## Interview Questions

- A process holds a lock with an expiration of 30 seconds. Why is checking the lock before writing not enough?
- What is the difference between a model that was checked and a test that passed one million times?
- What would you remove from the description of a system in order to model it?
- TLC found no error. What can still be wrong?

## References

- [Newcombe et al., "How Amazon Web Services Uses Formal Methods", Communications of the ACM, 2015](https://doi.org/10.1145/2699417)
- [Leslie Lamport: The TLA+ Home Page](https://lamport.azurewebsites.net/tla/tla.html)
- [Hillel Wayne: Learn TLA+](https://learntla.com/)
- [TLA+ tools: repository and downloads](https://github.com/tlaplus/tlaplus)
