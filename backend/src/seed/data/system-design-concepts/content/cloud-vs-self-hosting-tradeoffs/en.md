---
version: 1.1
updatedAt: 2026-12-24
title: "Cloud vs. Self-Hosting, and When to Distribute at All"
description: "A store that needs 20 servers for two hours a day uses only 31% of what it would buy for the peak. When renting is cheaper, when buying is, and the costs that do not appear in the price table."
difficulty: Beginner
readingTime: 5
tags:
  - Cloud Architecture
  - Distributed Systems
  - Fundamentals
  - Trade-offs
prerequisites:
  - Basic client-server architecture
related:
  - label: Stateless Services and Decoupling Compute from Data
    slug: stateless-services-and-decoupling
  - label: Horizontal vs. Vertical Scaling
    slug: horizontal-vs-vertical-scaling
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
---

## Overview

A store needs 2 servers at dawn, 8 during the day and 20 between 7 pm and 9 pm. How much does it use if it buys for the peak?

| | Servers |
|---|---|
| Bought, for the peak | 20 |
| Used, on average | 6.3 |
| Use of what was bought | **31%** |

If the cloud charges by the hour, it can cost up to **3.2 times** more per server and still come out even. With a constant load, this advantage disappears: the use would be close to 100%, and each hour rented costs more than each hour bought.

This is a calculation, not a price quotation. Do the same with your load, before any discussion of opinion.

## It Is Not Yes or No

```mermaid
flowchart LR
    A["Your servers"] --> B["Rented servers"] --> C["Managed database and queue"] --> D["Ready product"]
    A -.- X["more control, more work"]
    D -.- Y["less control, less work"]
```

Each part of the system can be at a different point. It is common to rent the database, run your own application and buy a ready product for e-mail.

The question for each part: **is this what makes customers choose us?** If not, prefer that somebody else takes care of it.

## What the Price Table Does Not Show

| In the cloud | On your own |
|---|---|
| Data leaving, charged per GB | A machine that breaks on Sunday |
| Each environment for testing, turned on all the time | Updates, backups and security |
| Logs and metrics, by volume | Buying weeks before needing it |
| The jump of price on passing a limit | Somebody to be called at night |

The outgoing traffic surprises the most. A site of videos or files can pay more for it than for the servers.

And the salary weighs more than the machine in small companies. If the managed database costs 200 more per month and saves one day of work, it is already cheaper.

## Where Each One Wins

**Cloud:**
- Load that varies a lot, or that nobody knows yet.
- Small team, with nobody to operate.
- Ready things that are difficult to build: storage that does not lose files, several regions.

**Your own, or a rented fixed server:**
- Large and constant load.
- Much outgoing data.
- Rules about where the data can be.
- Special equipment, used all day.

Between the two there is a good and forgotten option: a **simple server for a fixed price**, with Docker. It holds more users than most projects will have.

## One Machine Goes Far

A study from 2015, "Scalability! But at what COST?", compared graph systems spread over many processors with **a single thread** of a good program on a laptop. In several cases, the thread won. Before renting ten machines, see what one can do.

## Getting Stuck

Leaving a cloud is expensive, and avoiding everything that is exclusive to it is too: you pay to use only the simplest. A middle path:

- Prefer what exists in many places: PostgreSQL, Redis, containers, S3-compatible storage.
- Use what is exclusive when the gain is large, and write down what it would take to leave.
- Keep a **copy of the data** outside, that you know how to restore. Without the data, there is no leaving.

## Do Not Forget the Limit

An error in a loop, or an attack, becomes an invoice. On the first day: an alert of expense, and a maximum on everything that grows by itself. Many alerts arrive hours late, so the maximum matters more.

## Trade-offs

- **Cloud**: starts in minutes and grows without buying, with a higher price per hour and less control.
- **On your own**: cheap at constant load, and requires people.
- **A mixture** is normal: the base that never changes on fixed servers, and the peak in the cloud.

## Interview Questions

- How does the variation of the load change the cheaper choice?
- What costs are usually missing from the comparison?
- What would you do on the first day to avoid a surprise invoice?
- When is it worth using something exclusive to a cloud?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 1, "Trade-Offs in Data Systems Architecture", sections "Cloud Versus Self-Hosting" and "Distributed Versus Single-Node Systems"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- Frank McSherry, Michael Isard, and Derek G. Murray — ["Scalability! But at what COST?"](https://www.usenix.org/system/files/conference/hotos15/hotos15-paper-mcsherry.pdf) (HotOS XV, 2015), the measured case that a single-threaded program can beat a large cluster
- David Heinemeier Hansson — ["Why we're leaving the cloud"](https://world.hey.com/dhh/why-we-re-leaving-the-cloud-654b47e0) (37signals), a concrete accounting of when steady load makes self-hosting cheaper
- Martin Fowler — ["Microservice Trade-Offs"](https://martinfowler.com/articles/microservice-trade-offs.html), on what independent deployability actually costs
