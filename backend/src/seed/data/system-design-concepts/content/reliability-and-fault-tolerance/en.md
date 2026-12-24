---
version: 1.1
updatedAt: 2026-12-24
title: "Reliability and Fault Tolerance: Faults vs. Failures"
description: "One recommendation service that did not answer took a whole store down to zero. With a time limit, 59% of the requests passed. With a circuit breaker, 96%. How a small fault becomes a failure, and how to stop it."
difficulty: Beginner
readingTime: 5
tags:
  - Fault Tolerance
  - Fundamentals
  - Reliability
  - Distributed Systems
prerequisites:
  - Basic client-server architecture
related:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: CAP Theorem
    slug: cap-theorem
  - label: Load Balancing Strategies
    slug: load-balancing-strategies
  - label: Chaos Engineering
    slug: chaos-engineering
---

## Overview

The page of a store shows the product and, below, recommendations. The recommendation service got stuck: accepted the connection and never answered. I simulated the store, with 50 requests at a time, for 5 seconds:

| The store | Requests answered |
|---|---|
| Recommendations normal | 1,940 |
| Stuck, without a time limit | **0** |
| Stuck, with a limit of 200 ms | 1,150 |
| Stuck, with a limit and a circuit breaker | **1,860** |

The product was ready in all the cases. Without a limit, the first 50 requests waited forever, and occupied all the places. The least important part took down the most important one.

A **fault** is a part that breaks. A **failure** is the system stopping for the user. Faults always happen. The work is not to let one become the other. The tests are in Node.js 24.

## Three Defenses

```mermaid
flowchart LR
    P["Request"] --> D{"Circuit open?"}
    D -->|"yes"| F["Page without recommendations"]
    D -->|"no"| C["Call, up to 200 ms"]
    C -->|"answered"| O["Complete page"]
    C -->|"timeout"| F
```

1. **A time limit on every call through the network.** Many libraries come without one, or with minutes.
2. **An alternative answer.** Without recommendations, show the page without them. Decide for each dependency: is it essential or optional?
3. **A circuit breaker.** After 10 failures in a row, stop calling for 2 seconds. The 200 ms of each request disappear, and the other service has peace to recover.

More details in [Resilience](circuit-breakers-and-bulkheads).

## The Arithmetic of Parts

**In a line**, the faults add up. Five services at 99.9%, all essential, give 99.5%: from 43 minutes to **216 minutes** stopped per month.

**In parallel**, they multiply. Two copies at 99% give 99.99%. But only if they fail for different reasons:

| Two copies of 99% | Together |
|---|---|
| Independent faults | 99.990% |
| 10% of the faults in common | **99.892%** |

A tenth in common, and the gain almost disappears. And the common causes are the usual ones: the same rack, the same wrong configuration, the same version with the same error, the same expired certificate.

This is why the most dangerous fault is not the disk. It is **what is equal everywhere**, and arrives everywhere at the same time.

## People

Most large stops come from a change made by somebody: a configuration, a version, a command. Blaming the person does not prevent the next one. What helps:

- Release to 1% first, and be able to go back in one minute.
- Commands that show what they will do before doing it.
- After an incident, ask "what allowed this?", and not "who?".

## The Backup

Copies do not protect from everything. A wrong `DELETE` is copied to all in milliseconds. Only a backup from before saves you.

And a backup never restored is a hope. Restore it once a month, automatically, and measure how long it takes.

## How Much Is Enough

100% does not exist, and each nine costs much more. The user's phone itself does not have 99.99%. Choose a goal by what the user notices: see [SLOs](slos-slis-and-error-budgets).

And remember that some faults have to be **prevented**, because they have no cure: leaked data does not come back.

## Trade-offs

- **Short limit**: frees quickly, and cancels slow answers that would arrive.
- **More copies**: tolerate the loss of a machine, and not the same error in all.
- **An answer without a part**: keeps selling, and hides the problem. Measure how many times it was used.

## Interview Questions

- How did an optional service stop the whole store?
- What does the circuit breaker add to the time limit?
- Why do two copies not multiply the nines in practice?
- Against what does a copy of the database not protect?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 2, "Defining Nonfunctional Requirements", section "Reliability and Fault Tolerance"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Google SRE Book — "Embracing Risk"](https://sre.google/sre-book/embracing-risk/) — SLOs, error budgets, and why 100% reliability is the wrong target
- [Google SRE Book — "Postmortem Culture: Learning from Failure"](https://sre.google/sre-book/postmortem-culture/) — what blameless actually means in practice
- [AWS — "Summary of the Amazon S3 Service Disruption in the Northern Virginia (US-EAST-1) Region"](https://aws.amazon.com/message/41926/) — a real incident review of an operator mistyping a runbook command, and the tooling changes that followed
