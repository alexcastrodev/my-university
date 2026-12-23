---
version: 1.0
updatedAt: 2026-12-23
title: "Queueing Theory for Backend Developers"
description: "Little's law, the utilization curve and the cost of variability, with simulated numbers: why 95% of capacity is 10 times slower than 50%, why one shared queue beats four, and how a load test can hide a 2-second pause."
difficulty: Intermediate
readingTime: 8
tags:
  - Performance
  - Capacity
  - Distributed Systems
prerequisites:
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
related:
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Back-of-the-Envelope Capacity Estimation"
    slug: back-of-envelope-capacity-estimation
  - label: "Metastable Failures and Load Shedding"
    slug: metastable-failures-and-load-shedding
---

## Overview

Why does a service that uses 90% of its capacity answer 5 times slower than when it was at 50%, if the code is the same? Because of the queue. Three ideas from queueing theory answer most of the capacity questions of a backend: **Little's law**, the **curve of utilization**, and the **effect of variability**. None requires more than one multiplication.

## Little's Law

> items in the system = arrival rate × time that each one stays

In 1961, John Little proved that this holds without depending on the distribution of the arrivals or of the service time. It is only necessary that the system is stable: what enters, leaves.

Three daily uses:

- **Connection pool.** 200 queries per second, 15 ms each: 200 × 0.015 = 3 connections busy on average. A pool of 100 does not help.
- **Threads.** 500 requests per second that take 200 ms occupy 100 threads. If the dependency goes to 2 s, they become 1,000.
- **Delay of a queue.** 6,000 messages waiting, consumed at 100 per second: the new one waits 60 seconds.

## The Curve of Utilization

One server, 10 ms of work per request, random arrivals. Simulated with 400 thousand requests:

| Utilization | Average | p99 |
|---|---|---|
| 50% | 20 ms | 92 ms |
| 70% | 33 ms | 154 ms |
| 80% | 49 ms | 225 ms |
| 90% | 103 ms | 493 ms |
| 95% | 207 ms | 954 ms |

The simplest formula, for this case, is `service time / (1 - utilization)`. From 50% to 80%, it becomes 2.5 times slower. From 90% to 95%, only 5 points, it **doubles**.

This is why autoscaling is configured at 60% or 70% and not at 95%. The rest is not waste: it is what keeps the response time.

## Variability Costs as Much as Load

The same 80% of utilization and the same average of 10 ms per request, changing only the distribution:

| Service time | Average | p99 |
|---|---|---|
| always 10 ms | 30 ms | 113 ms |
| random (exponential) | 49 ms | 225 ms |
| 90% take 2 ms and 10% take 82 ms | **146 ms** | **737 ms** |

In the last line, the fast requests wait behind the slow ones. It is the effect of one report in the same queue as the quick queries. Separating the slow work into its own pool usually gains more than optimizing it.

## One Queue or Several

Four servers at 80%, with the same total load:

| Organization | Average | p99 |
|---|---|---|
| one queue for each server | 52 ms | 254 ms |
| **one single queue for the four** | **17 ms** | **67 ms** |

With separate queues, a server can be idle while there are people waiting in another. That is why a bank uses a single line, and why a load balancer that chooses the **least busy** server beats a simple rotation. It is also why one pool of 20 connections is better than 4 of 5.

The exception is the previous section: put together what is similar, and separate what has a very different duration.

## Coordinated Omission: the Load Test That Lies

A service answers in 1 ms, and stops completely for 2 seconds in the middle of a 100-second test, at 100 requests per second.

| How the test sends | p99 | p99.9 | Maximum |
|---|---|---|---|
| waits for the answer before sending the next | 1 ms | 1 ms | 1,991 ms |
| sends at the scheduled time, no matter what | **1,011 ms** | **1,911 ms** | 2,001 ms |

In the first form, the test stopped together with the service and measured the pause only once. In the second, it counted the 200 requests that real users would have sent. Gil Tene called this problem **coordinated omission**.

Use a tool with a constant arrival rate: `wrk2`, `constant-arrival-rate` in k6, or the open model of Gatling. And measure from the moment when the request **should** have left.

## Trade-offs

- **The formula for one server is pessimistic for several.** With more servers sharing one queue, the curve rises later. It rises just as abruptly near 100%.
- **Real arrivals are not so random.** They come in groups: scheduled tasks on the hour, a notification sent to everyone, retries. It is worse than the table.
- **Average utilization hides peaks.** 50% in one minute can be 100% for half of it.
- **Little's law gives averages.** It does not tell the p99. For that, measure.

## Interview Questions

- An API receives 300 requests per second and each one holds a connection for 20 ms. How many connections are busy on average, and which pool size would you choose?
- The CPU went from 80% to 90% and the response time doubled. Is there a bug?
- The load test showed a p99 of 5 ms, and in production it is 800 ms. What do you suspect in the test?
- When is it better to separate one queue into two?

## References

- [John D. C. Little, "A Proof for the Queuing Formula: L = λW", Operations Research, 1961](https://doi.org/10.1287/opre.9.3.383)
- [Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013](https://doi.org/10.1145/2408776.2408794)
- [wrk2: a constant throughput load generator, with the explanation of coordinated omission](https://github.com/giltene/wrk2)
