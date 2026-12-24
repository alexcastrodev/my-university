---
version: 1.1
updatedAt: 2026-12-24
title: "Scalability and Maintainability: Load Parameters and the Operability-Simplicity-Evolvability Triad"
description: "The average customer had 15 items, and 99% had at most 10. One had a million, and their screen took 36 ms instead of 0.2. Choose the right number before growing, and keep the code easy to change."
difficulty: Intermediate
readingTime: 5
tags:
  - Scalability
  - Maintainability
  - Fundamentals
  - Architecture
prerequisites:
  - "Horizontal vs. Vertical Scaling"
related:
  - label: "Horizontal vs. Vertical Scaling"
    slug: horizontal-vs-vertical-scaling
  - label: "Stateless Services and Decoupling Compute from Data"
    slug: stateless-services-and-decoupling
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
---

## Overview

I created 200 thousand customers in PostgreSQL 18, with 3 million items, and added up the items of each one:

| Customer | Items | Time of the sum |
|---|---|---|
| The average | 15 | |
| 99% of them have up to | 10 | 0.2 ms |
| The largest | **1,000,000** | **36 ms** |

The average is **greater** than what 99% of the customers have. A single one pulled it. Whoever designs looking at the average designs for somebody who does not exist, and is surprised by the largest customer, who is usually the one that pays the most.

"Is this system scalable?" has no answer. The right question: **what grows, and what breaks first when it doubles?**

## Find the Number That Hurts

"A thousand users" says little. These say more:

| System | The number that usually hurts |
|---|---|
| Social network | followers of the most popular person |
| Chat | people in the same room |
| Store | orders of the **same product** at the same moment |
| Company system | rows of the largest customer |
| Files | size of the largest one |

They have something in common: they are about **concentration**, and not about the total. The total can be divided among machines. A single row with everybody on top of it cannot.

## Two Questions

1. If the load doubles and the machines remain, how much slower does it become?
2. If the load doubles, how many more machines to keep the same time?

If the answer to the second is "double", great. If it is "four times", something is being shared. See [Vertical and Horizontal Scaling](horizontal-vs-vertical-scaling).

Measure it, with test data that have the **uneven shape** of the real data. A test with 15 items for each one would pass.

## What Machines Can Share

| Share | Example | Limit |
|---|---|---|
| Everything | one large machine | the largest for sale |
| The disk | databases in the cloud, with separate storage | who writes is usually one |
| Nothing | data divided among machines | joining data from two of them |

Start with the first. It goes further than it seems.

## Do Not Build for a Million

Preparing for 1,000 times the current load costs months, and usually prepares for the wrong problem: only growth shows what hurts. A practical rule: design for **10 times** today, and know what you would change at 100.

What is worth doing early is what is expensive to change later: identifiers, the format of the events, which customer each row belongs to.

## Easy to Maintain

Most of the cost of a system comes after the launch: fixing, updating, understanding. Three qualities:

**Easy to operate.** Whoever is on duty finds what is happening, goes back a version in a minute, and does not need to know a secret command.

**Simple.** There are two types of complexity:

| | Example | What to do |
|---|---|---|
| Of the problem | tax rules are complicated | accept, and isolate in one place |
| Created by us | five services for a form | remove |

**Easy to change.** Nobody guesses the future. What helps is being able to change with confidence: tests, small deliveries and parts that know little about each other.

A test: how long does a new person take to publish a small change?

```mermaid
flowchart LR
    A["What grows?"] --> B["Measure with uneven data"]
    B --> C["What breaks first?"]
    C --> D["Fix only that"]
    D --> A
```

## Trade-offs

- **Preparing early** avoids a rewrite, and delays what customers want today.
- **Abstractions** hide details that do not matter. The wrong one hides what matters, and is worse than repeated code.
- **More speed** often costs simplicity. Ask for a measurement before accepting.

## Interview Questions

- Why can the average be greater than what 99% have?
- What number would you follow in a chat?
- What is worth deciding early, even with few users?
- What is the difference between the complexity of the problem and the one we create?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 2, "Defining Nonfunctional Requirements", sections "Scalability" and "Maintainability"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Michael Stonebraker — "The Case for Shared Nothing" (HPTS, 1985)](https://dsf.berkeley.edu/papers/hpts85-nothing.pdf)
- [Frederick P. Brooks Jr. — "No Silver Bullet: Essence and Accidents of Software Engineering" (IEEE Computer, 1987)](https://ieeexplore.ieee.org/document/1663532)
- [Google SRE Book — Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/)
