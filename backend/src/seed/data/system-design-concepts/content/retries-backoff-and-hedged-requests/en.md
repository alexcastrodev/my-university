---
version: 1.1
updatedAt: 2026-12-24
title: "Retries, Backoff, and Hedged Requests"
description: "In a simulation with 1,000 clients that failed together, waiting a fixed second never let the server recover, and a random wait finished in 30 s. How to try again without making it worse, and how a second request cuts the slowest ones."
difficulty: Advanced
readingTime: 8
tags:
  - Resilience
  - Distributed Systems
  - Fault Tolerance
  - Performance
  - Reliability
prerequisites:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
related:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
---

## Overview

A server goes down for 5 seconds, and 1,000 clients fail together. If each one tries again after exactly 1 second, they all return together, and the server cannot recover. If each one waits a random time, everybody is served in 30 seconds.

Trying again is necessary, because small failures always happen. This lesson shows how to do it without turning a small failure into a large one. The numbers come from simulations that I ran.

## Waiting a Random Time

The server of the simulation serves 100 requests per second, and refusing a request costs 5% of serving one.

| Wait between attempts | Largest peak in 100 ms | Requests sent | Everybody served in |
|---|---|---|---|
| Always 1 s | 1,000 | more than 1 million | never |
| Doubles each time | 1,000 | more than 100 thousand | never |
| Doubles, half of it random (*equal jitter*) | 75 | 7,488 | 40.2 s |
| Doubles, all of it random (*full jitter*) | 34 | 7,730 | 30.2 s |

Doubling the wait does not solve it alone: everybody doubles together. What separates the clients is the random part, called *jitter*.

If refusing were free, the fixed wait would finish in 104 s and the one that only doubles in 1,965 s. That is still much worse.

```java
static <T> T retry(int maxAttempts, Callable<T> call) throws Exception {
  long base = 100, cap = 20_000;
  for (int attempt = 0; ; attempt++) {
    try {
      return call.call();
    } catch (IOException e) {
      if (attempt + 1 == maxAttempts) throw e;
      long limit = Math.min(cap, base * (1L << attempt));
      Thread.sleep(ThreadLocalRandom.current().nextLong(limit + 1));
    }
  }
}
```

Three details of this code matter: it has a maximum of attempts, a maximum wait, and it only repeats an error that can go away by itself.

## When Not to Try Again

| Answer | Try again? |
|---|---|
| Connection refused, timeout, `503` | yes |
| `429` | yes, after the time in `Retry-After` |
| `400`, `401`, `404`, `422` | no: the answer will be the same |
| Timeout in a payment | only with an idempotency key |

A timeout does not say that the operation failed. It may have worked, and only the answer was lost. See [Idempotency in Distributed Systems](idempotency).

## Only One Layer Should Repeat

If three services in a chain try 3 times each, one request from the user becomes 3 × 3 × 3 = **27** requests to the last one. With 4 attempts, 64. Choose one layer, normally the one closest to the user.

Two more limits help:

- **A total deadline.** If the user waits 2 seconds, do not start an attempt after that.
- **A budget.** For example, repetitions can be at most 10% of the requests. When the service is really down, the budget ends and the repetitions stop.

## Hedged Requests

This technique is not for errors. It is for requests that are taking too long. If the answer does not arrive in the usual time, send the same request to another replica and use the first answer.

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Replica A
    participant B as Replica B
    C->>A: request
    Note over C: 95% of the answers<br/>would already be here
    C->>B: same request
    B-->>C: answer
    C->>A: cancel
```

I simulated a page that makes 100 calls and needs all of them. In each call, 1% are very slow.

| | Half of the pages took up to | 99% took up to |
|---|---|---|
| Without a second request | 696 ms | 2,829 ms |
| With a second request after 21 ms | 30 ms | 513 ms |

This cost 4.9% more requests. In the article "The Tail at Scale", Google reports the same effect in a real system: from 1,800 ms to 74 ms, with 2% more requests.

It works when one replica is slow by chance. If all are overloaded, the second request only increases the load. And it is only for operations that can run twice.

## Trade-offs

- **More attempts hide small failures and make large ones worse.** Use few, 3 or 4.
- **Full jitter spreads better**, but a client can receive a very short wait.
- **Retry and circuit breaker complete each other**: the retry handles a quick failure, and the [circuit breaker](circuit-breakers-and-bulkheads) stops when it is not quick.

## Interview Questions

- Why does doubling the wait, without a random part, not solve the problem?
- Three layers try 3 times each. How many requests reach the last one?
- Why can a retry after a timeout charge the customer twice?
- When does a hedged request make the situation worse?

## References

- [AWS Builders' Library — Marc Brooker, "Timeouts, retries, and backoff with jitter"](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
- [AWS Architecture Blog — Marc Brooker, "Exponential Backoff and Jitter"](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/)
- [Jeffrey Dean and Luiz André Barroso — "The Tail at Scale", Communications of the ACM 56(2), 2013](https://www.barroso.org/publications/TheTailAtScale.pdf)
- [Google SRE Book — Chapter 22: Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/)
