---
version: 1.0
updatedAt: 2026-12-23
title: "Metastable Failures and Load Shedding"
description: "Why a service stays down after the cause is gone, shown in a simulation: retries keep it busy with requests nobody awaits anymore. What prevents it (a short queue, deadlines, retry budgets), and what really works to get out of it."
difficulty: Advanced
readingTime: 9
tags:
  - Resilience
  - Distributed Systems
  - Reliability
  - Performance
prerequisites:
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
related:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Rate Limiting"
    slug: rate-limiting
  - label: "Queueing Theory for Backend Developers"
    slug: queueing-theory-for-backend-developers
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
---

## Overview

A service gets slow for 10 seconds. The cause goes away. The service **stays down**, for hours, until someone intervenes. Bronson and colleagues gave this a name in 2021: a **metastable failure**. The trigger starts it, but what keeps it alive is a loop inside the system itself, almost always retries.

It is not rare. Huang and colleagues studied 22 of these failures in 11 organizations, and found them in at least 4 of 15 major AWS outages in a decade. The defense is to accept less work than arrives, on purpose: **load shedding**.

## Seeing It Happen

A simulation with common numbers. The service handles 100 requests per second (10 workers, 100 ms each). It receives 80 per second. Each client waits 1 second and tries up to 3 more times. Between second 30 and second 40, each request takes 4 times longer.

| Period | Useful answers per second |
|---|---|
| before | 79 |
| during the slowness | 4 |
| 40 to 60 s, the cause is already gone | **0** |
| 120 to 180 s | **0** |

The service is not stopped. It works at 100%, on requests whose client already gave up. Each abandoned request comes back up to 3 times, so 321 arrive per second instead of 80. The work thrown away generates more work.

## The Two States

```mermaid
stateDiagram-v2
    Stable --> Overloaded: trigger (slowness, deploy, peak)
    Overloaded --> Overloaded: retries keep the queue full
    Overloaded --> Stable: only with intervention
```

At 80 requests per second, the system is **vulnerable**: it works, but a push is enough to change state. With the same trigger and other loads:

| Normal load | After the trigger |
|---|---|
| 24 per second | recovers by itself |
| 30 per second | does not recover |
| 80 per second | does not recover |

The limit is not the capacity of 100. It is the capacity divided by the amplification: with 3 retries, each request can become 4, so 100 / 4 = 25. Above that, the system depends on nothing going wrong.

## What Prevents It

The same slowness at 80 requests per second, changing one thing at a time:

| Defense | 40 to 60 s | 60 to 120 s |
|---|---|---|
| none | 0 | 0 |
| no retries at all | 0 | 78 |
| retry budget of 10% | 0 | 40 |
| **queue limited to 50** | **82** | 81 |
| **discard what has already expired** | **91** | 81 |

Removing the retries breaks the loop, but the old queue still has to be drained. Limiting the queue, or discarding the expired requests, solves it immediately.

### The size of the queue

With the limit at 100 instead of 50, the system does **not** recover. The reason is arithmetic: 100 requests waiting, at 100 per second, are 1 second of queue, exactly the client's timeout. Everything that leaves the queue is already dead.

> maximum queue < capacity × (client timeout − service time)

An unlimited queue is the default in many libraries, and is the worst choice here.

### Discarding what has expired

Send the deadline with the request, and check it **before** starting the work:

```java
if (Instant.now().isAfter(request.deadline())) {
    return;                    // nobody is waiting anymore
}
```

gRPC propagates the deadline by itself. In HTTP, use a header of your own.

### Refusing early and cheaply

```java
if (!slots.tryAcquire()) {
    return ResponseEntity.status(503).header("Retry-After", "2").build();
}
```

The refusal must cost much less than the work, and must happen before reading the body, opening a transaction or calling another service.

## Which Requests to Refuse

Refusing at random is a bad idea when one user action makes several calls. If each of 4 calls has a 50% chance of passing, the complete action succeeds in only 6% of the cases, and the rest of the work is wasted.

WeChat's system, DAGOR, solves this by giving each request a priority **at the entrance**, by type of action and by user, which goes along with all the internal calls. An overloaded service refuses below a level and informs the ones that call it, so that they stop sending.

A simple version is enough for most: three levels.

1. Critical: paying, signing in.
2. Normal: browsing.
3. Can wait: recommendations, reports, prefetching.

## Getting Out of It

When it has already happened, the intuitive measures do not work. Still in the simulation:

| Intervention at second 60 | Result |
|---|---|
| restart, emptying the queue | falls again |
| refuse 100% of the new requests for 60 s, keeping the queue | does not recover |
| empty the queue and refuse 50% for 10 s | does not recover |
| empty the queue and refuse 80% for 10 s | **recovers** |

Emptying is not enough, because the clients already have retries scheduled. It is necessary to empty **and** reduce the load below the recovery limit (here, 25 per second) until the retries run out, and only then open gradually. Have this switch ready: during an incident is not the time to write it.

## Other Loops of the Same Type

- **Cold cache**: the cache falls, the database receives everything, gets slow, and the answers do not arrive in time to fill the cache.
- **Health check**: the overloaded replica does not answer the check in time, is killed, and the others receive its load.
- **Automatic failover**: moving the traffic of one region to another that was already near its limit.

The question to ask of each design is: **when this gets slow, does it do more work or less?**

## Trade-offs

- **Refusing is visible.** Some users see an error so that the others are served. Without it, nobody is.
- **Headroom costs money.** Running below the recovery limit wastes machines. Defenses are cheaper than idle capacity.
- **A short queue refuses normal peaks.** Measure the peaks before choosing the size.
- **The simulation is a model.** It shows the mechanism, not your numbers. Repeat it in a load test that goes over capacity **and comes back**: most tests stop before the return.

## Interview Questions

- A service was overloaded for a minute because of a deploy. The deploy was reverted and it is still down. What do you look at first?
- Why can a longer queue reduce the number of requests served with success?
- A service handles 1,000 requests per second, and its clients try 2 more times. Up to what load does it recover by itself?
- Why is it better to assign the priority at the entrance than in each service?

## References

- [Bronson, Aghayev, Charapko and Zhu, "Metastable Failures in Distributed Systems", HotOS 2021](https://doi.org/10.1145/3458336.3465286)
- [Huang et al., "Metastable Failures in the Wild", OSDI 2022](https://www.usenix.org/conference/osdi22/presentation/huang-lexiang)
- [Zhou et al., "Overload Control for Scaling WeChat Microservices", SoCC 2018](https://doi.org/10.1145/3267809.3267823)
- [Amazon Builders' Library: Using load shedding to avoid overload](https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/)
- [Google SRE Book: Handling Overload](https://sre.google/sre-book/handling-overload/)
