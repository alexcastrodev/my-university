---
version: 1.1
updatedAt: 2026-12-24
title: "Describing Performance: Latency, Response Time, and Percentiles"
description: "The average said 60 ms, and one in every 50 people waited 2 seconds. What percentiles are, why the average of two p99 gave 898 ms when the real one was 20 ms, and the test that hides the slow requests."
difficulty: Beginner
readingTime: 7
tags:
  - Performance
  - Fundamentals
  - Monitoring
  - SLAs
prerequisites:
  - Basic statistics (mean, median)
related:
  - label: Rate Limiting
    slug: rate-limiting
  - label: Designing a Metrics Monitoring and Alerting System
    slug: metrics-monitoring-and-alerting-system
  - label: Load Balancing Strategies
    slug: load-balancing-strategies
---

## Overview

Of each 100 requests, 98 take 20 ms and 2 take 2 seconds. The average is **60 ms**. Nobody waited 60 ms: almost everybody waited 20, and some waited 2,000. The average described a user that does not exist.

This lesson shows how to describe speed with percentiles, and three errors that make the numbers lie.

## Percentiles

Put the times in order, from the fastest to the slowest. The percentile is the time at a position of that list.

| Name | Meaning | In the example |
|---|---|---|
| p50, or median | half took up to this time | 20 ms |
| p99 | 99 of each 100 took up to this time | 2,000 ms |
| p99.9 | 999 of each 1,000 | 2,000 ms |

Use p50 for the common experience and p99 for the bad one. With 10,000 requests per second, 1% are 100 people waiting **every second**.

The average is still useful for calculating capacity, because it represents the total work.

## The Page Is as Slow as Its Slowest Call

If a page makes several calls, only one slow call is enough to delay it. The chance of finding at least one of the slowest 1%:

| Calls per page | Pages affected |
|---|---|
| 1 | 1% |
| 10 | 9.6% |
| 100 | 63.4% |

With 100 calls, what was rare becomes the most common. [Hedged requests](retries-backoff-and-hedged-requests) are one way to reduce this.

## Error 1: The Average of Percentiles

Server A answered 99,800 requests, and server B, which had a problem, 200.

| | p99 |
|---|---|
| Server A | 19 ms |
| Server B | 1,776 ms |
| Average of the two | **898 ms** |
| Real, with all the requests together | **20 ms** |

The average of percentiles has no meaning, and the error can go either way. This also applies to joining minutes to form an hour.

The solution is to keep a **histogram**: how many requests fell in each time range. Counts can be added, and the percentile is calculated at the end. In Prometheus:

```
histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))
```

The `sum` comes before the calculation of the percentile, and never after.

## Error 2: Measuring Only Inside the Server

```mermaid
flowchart LR
    A["Network"] --> B["Waiting in the queue"]
    B --> C["Processing"]
    C --> D["Network"]
```

The user waits for everything. A timer inside your code sees only the processing. When the server is overloaded, the queue grows and your timer continues to show a good number.

Measure also in the load balancer, or in the user's browser.

## Error 3: The Test That Waits

Many load tests send a request, wait for the answer, and only then send the next one. If the server stops for 10 seconds, the test stops too, and records **one** slow request. In real life, the users continue to arrive.

I simulated a server that answers in 1 ms and stops for 10 seconds in a test of 100 seconds:

| Test | Requests recorded | p99 |
|---|---|---|
| Waits for the answer before the next one | 9,001 | 1 ms |
| Sends 100 per second, whatever happens | 10,000 | **9,011 ms** |

This is called *coordinated omission*. Use tools with a constant rate, such as `wrk2`, or k6 with `constant-arrival-rate`.

## Defining a Target

A good target has a percentile, a time and a period: "99% of the requests in under 300 ms, over 30 days".

- The **SLO** is the internal target.
- The **SLA** is the contract with the customer, with a penalty. Keep the SLA looser than the SLO.

Say also what is counted. An error that answers in 2 ms improves the p99, so measure the errors separately.

## Trade-offs

- **A higher percentile** shows more problems, and costs much more to improve. After p99.9, a large part is chance.
- **Few requests, unstable percentile.** With 100 requests, the p99 is just the second slowest one.
- **Histograms are approximate**: the precision depends on the ranges you choose.

## Interview Questions

- How can the average be 60 ms if nobody waited 60 ms?
- Why can you not calculate the average of the p99 of several servers?
- A page makes 100 calls. How many pages find the slowest 1%?
- How can a load test show a p99 of 1 ms on a server that stopped for 10 seconds?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 2, "Defining Nonfunctional Requirements", section "Describing Performance"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Jeffrey Dean and Luiz André Barroso — "The Tail at Scale", Communications of the ACM 56(2), 2013](https://research.google/pubs/the-tail-at-scale/)
- [Google SRE Book — Chapter 4: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)
- [Prometheus Documentation — Histograms and Summaries](https://prometheus.io/docs/practices/histograms/)
