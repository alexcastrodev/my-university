---
version: 1.1
updatedAt: 2026-12-24
title: "Chaos Engineering"
description: "We believed that the cache was optional. We paused Redis for 5 seconds, and the answers went from 0 to 4,541 ms. Three options in the client, and it became 116 ms. How to do an experiment that finds this before your users."
difficulty: Advanced
readingTime: 5
tags:
  - Resilience
  - SRE
  - Reliability
  - Distributed Systems
  - Testing
prerequisites:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
related:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Multi-Region Architecture and Disaster Recovery"
    slug: multi-region-architecture-and-disaster-recovery
---

## Overview

The code had a `try/catch` around Redis and, if it failed, read from the database. Everybody agreed: "if the cache falls, the application continues". I tested. With 200 requests per second passing, I **paused** Redis for 5 seconds:

| | Median in the first second of the pause |
|---|---|
| We expected | about 15 ms (the time of the database) |
| Happened, with the default options | **4,541 ms** |
| After three options | **116 ms** |

The `catch` was never executed. The client did not give an error: it waited. This is what **chaos engineering** is for: causing a small fault, on purpose, to discover whether what we believe is true.

I ran the tests with Redis 8, `ioredis` 5 and Node.js 24.

## What Was Wrong

```javascript
const redis = new Redis(url, {
  commandTimeout: 100,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
});

async function getProduct(id) {
  try {
    const cached = await redis.get(`product:${id}`);
    if (cached) return JSON.parse(cached);
  } catch {
    // The cache is optional: continue to the database.
  }
  return findInDatabase(id);
}
```

- **`commandTimeout`**: without it, a command waits as long as necessary.
- **`enableOfflineQueue: false`**: by default, with the connection down, the client **keeps** the commands to send later.
- **`maxRetriesPerRequest`**: by default there are 20 attempts.

Nobody reads these lines in the documentation before the first incident. The experiment read them for us.

## Turned Off and Stuck Are Different

| Median in the first second | Default | Adjusted |
|---|---|---|
| Redis turned **off** | 4,829 ms | 15 ms |
| Redis **paused** | 4,541 ms | 116 ms |

When it is off, the connection is refused at once, and the adjusted code goes straight to the database. When it is stuck, each request waits for the whole limit. Test both. In real life, slow is more common than dead.

## An Experiment Has Four Parts

```mermaid
flowchart LR
    H["Hypothesis: without cache, up to 50 ms"] --> F["Fault: pause Redis for 5 s"]
    F --> M["Measure: time and errors"]
    M -->|"confirmed"| C["More confidence"]
    M -->|"wrong"| X["Fix and repeat"]
    X --> F
```

1. **What is normal**, in a number that the user feels: orders per minute, answer time.
2. **A hypothesis** with a number. "It will continue well" cannot be proved wrong.
3. **One fault**, which could happen.
4. **A stop button**, and who can press it, defined before.

Without a hypothesis, it is only breaking things.

## Where to Start

Not in production. The experiment above fits in a script with `docker pause` and `docker stop`, on your computer, and can run at each change of the code.

| Fault | What it usually finds |
|---|---|
| Pause a dependency | missing time limit |
| Turn off a server | requests cut halfway |
| Add 300 ms to the network | chained calls, one by one |
| Fill the disk | logs without a limit |
| Change the leader of the database | connections that never return |
| Expire a certificate | nobody was warned |

Go to production only when the previous environments pass, with a small part of the users, during working hours and with the team watching. If you **already know** that it will fail, do not test: fix it.

## The Question After

Confirmed that it works without the cache, there remains another one: does the **database** support all the traffic that the cache was holding? In the test, 200 per second started going to it. If the cache serves 95% of 10 thousand requests per second, the database goes from 500 to 10 thousand. It is another hypothesis, and another experiment.

## Trade-offs

- **In tests**: safe and automatic, and does not have the real traffic nor the real configuration.
- **In production**: shows the truth, and can cause a real incident.
- **It is worth more** in systems with many parts. With one server and one database, start with restoring the backup.

## Interview Questions

- Why was the `catch` never executed?
- Why is a stuck dependency worse than one that is off?
- What makes a hypothesis testable?
- The application survived without the cache. What is still missing to test?

## References

- [Principles of Chaos Engineering](https://principlesofchaos.org/) — community manifesto, originally authored by Netflix engineers
- Casey Rosenthal & Nora Jones, [*Chaos Engineering: System Resiliency in Practice*](https://www.oreilly.com/library/view/chaos-engineering/9781492043850/) (O'Reilly, 2020)
- [The Netflix Simian Army](https://netflixtechblog.com/the-netflix-simian-army-16e57fbab116) — Netflix Technology Blog
- [Netflix/chaosmonkey](https://github.com/Netflix/chaosmonkey) — Netflix, GitHub repository
- [REL12-BP05 Conduct game days regularly](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/rel_testing_resiliency_game_days_resiliency.html) — AWS Well-Architected Framework, Reliability Pillar
