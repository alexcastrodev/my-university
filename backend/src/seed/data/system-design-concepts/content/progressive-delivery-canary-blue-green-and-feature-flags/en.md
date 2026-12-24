---
version: 1.1
updatedAt: 2026-12-24
title: "Progressive Delivery: Canary, Blue-Green, and Feature Flags"
description: "With 100 requests, a canary noticed an error that doubled in only 1% of the cases. With 5,000, in 97%. How to release to a few first, how many requests are needed, and why the database is the difficult part."
difficulty: Intermediate
readingTime: 5
tags:
  - Deployment
  - Reliability
  - SRE
  - Distributed Systems
  - Operability
prerequisites:
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
related:
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Chaos Engineering"
    slug: chaos-engineering
---

## Overview

You release the new version to 5% of the users and look at the errors. Does it notice the problem? It depends on how many requests passed. I simulated it 2,000 times:

| Requests in each version | Error from 1% to 10% | Error from 1% to **2%** | False alarm |
|---|---|---|---|
| 100 | noticed 76% | noticed **1%** | 0% |
| 1,000 | noticed 100% | noticed 30% | 1% |
| 5,000 | noticed 100% | noticed **97%** | 1% |

A canary of five minutes on a site with few visits approves almost anything. It finds disasters, and not small worsenings. It is not useless, but you need to know what it does not see.

## Three Techniques

| | What it does | Going back |
|---|---|---|
| **Blue-green** | two complete environments, changes everybody at once | immediate |
| **Canary** | a few servers with the new version, and increase | quick |
| **Feature flag** | the code is there, turned off, and turns on by user | immediate, without deploying |

```mermaid
flowchart LR
    A["Deploy, flag off"] --> B["Canary: 1% of the servers"]
    B --> C["100% of the servers"]
    C --> D["Flag: team"]
    D --> E["10% of the users"]
    E --> F["100%"]
    F --> G["Remove the flag"]
```

The best idea of all is the separation: **deploying** is putting the code there, and **releasing** is letting people use it. They can be on different days.

Without any tool, start with this: a rolling deployment, with a check that the new server responds, and an easy way to go back.

## Always the Same 10%

If the draw is made at each page, a user sees the new button, then the old one, then the new one. In 5 pages, this happened to **41%** of the users. Use the hash of the identifier:

```javascript
import { createHash } from 'node:crypto';

export function isEnabled(flag, userId, percent) {
  const hash = createHash('sha256').update(`${flag}:${userId}`).digest();
  return hash.readUInt32BE(0) % 100 < percent;
}
```

The same user always gives the same number. On rising from 10% to 50%, nobody who was in leaves: I tested it with 10 thousand. The name of the flag enters the hash so that they are not always the same people to test everything.

## The Database Is the Difficult Part

During the change, the two versions run **together**, on the same database. I renamed a column, and the old version answered:

`ERROR: column "name" does not exist`

And going back to the old version would not solve it. Divide into steps, each one compatible with the previous one:

1. **Add** the new column.
2. Deploy: write in both, read from the old one. Fill in the old rows, in batches.
3. Deploy: read from the new one.
4. Days later, **remove** the old one.

It is boring, and it is what allows you to go back at any moment. The same applies to messages in queues and to the API.

## What to Compare

- **New against old at the same time**, and not against yesterday. The hour changes everything.
- Errors, the time of the 1% slowest, and **one number of the business**: completed orders. A button that disappeared does not give an error.
- Start the old version for comparison at the same moment, because a newly started server is slower.

Define before what makes it go back, and leave it automatic.

## Flags Grow Old

Each flag doubles the possible paths. With 10, there are 1,024 combinations, and nobody tested them. When it reaches 100%, **delete** the flag and the old code. Put a date on it at creation.

The exceptions are the emergency switches, which turn off an expensive function during a crisis. These remain, and need to be tested.

## Trade-offs

- **Blue-green**: simple to understand, with double the machines during the change, and everybody receives the error at the same time.
- **Canary**: few are affected, and needs traffic and good metrics.
- **Flags**: precise control, and code that needs to be cleaned.

## Interview Questions

- Why does a canary with few requests approve a bad version?
- Why use a hash instead of a draw?
- How do you rename a column without stopping?
- Why compare with the old version now, and not with yesterday?

## References

- [Continuous Delivery: Reliable Software Releases through Build, Test, and Deployment Automation](https://www.pearson.com/en-us/subject-catalog/p/continuous-delivery-reliable-software-releases-through-build-test-and-deployment-automation/P200000009113/9780321670229) — Jez Humble and David Farley, Addison-Wesley, 2010
- [Alec Warner and Štěpán Davidovič with Alex Hidalgo, Betsy Beyer, Kyle Smith, and Matt Duftler — Google SRE Workbook, Chapter 16, "Canarying Releases"](https://sre.google/workbook/canarying-releases/)
- [Blue Green Deployment](https://martinfowler.com/bliki/BlueGreenDeployment.html) — Martin Fowler
- [Feature Toggles (aka Feature Flags)](https://martinfowler.com/articles/feature-toggles.html) — Pete Hodgson, martinfowler.com
