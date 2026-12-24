---
version: 1.1
updatedAt: 2026-12-24
title: "Circuit Breakers and Bulkheads"
description: "One slow dependency left only 5% of the healthy requests answered in time. A bulkhead or a circuit breaker returned it to 100%. How each one works, and the order in resilience4j that opens the breaker of a healthy service."
difficulty: Advanced
readingTime: 8
tags:
  - Resilience
  - Distributed Systems
  - Fault Tolerance
  - Microservices
  - Reliability
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
related:
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "The API Gateway"
    slug: api-gateway
---

## Overview

One application calls two services, A and B, with the same 20 threads. A becomes slow and takes 5 seconds. B has no problem at all. Even so, only **5%** of the requests to B were answered within 1 second.

This is a cascading failure: the threads stay waiting for A, and there are none left for B. This lesson measures two protections. The **bulkhead** limits how much A can occupy. The **circuit breaker** stops calling A when it is bad.

I ran everything with resilience4j 2.3.0, for 8 seconds in each scenario, with about 50 requests per second to each service.

## What Each Protection Does

| Scenario | Requests to B answered in 1 s | Half of B took up to |
|---|---|---|
| No protection, A takes 5 s | 5% | 4,602 ms |
| Only a timeout of 500 ms in A | 50% | 761 ms |
| Bulkhead: at most 5 calls to A | 100% | 10 ms |
| Timeout and circuit breaker | 100% | 10 ms |

The timeout is necessary, but alone it was not enough: 50 calls per second waiting 500 ms occupy 25 threads, and there were 20. That is the calculation to do: **calls per second × time of each one = threads occupied**.

With the breaker, only 38 of about 400 calls reached A. This also helps A, which can recover without receiving the whole load.

## The Circuit Breaker

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: many failures
    Open --> HalfOpen: wait time ends
    HalfOpen --> Closed: tests pass
    HalfOpen --> Open: tests fail
```

- **Closed**: the calls pass, and it counts the failures.
- **Open**: it refuses immediately, without calling.
- **Half-open**: it lets some test calls pass, to see if the service returned.

In my test, 10 failures opened it. The service returned right after, but the calls were still refused until the 2 seconds of waiting ended. Then 3 good calls closed it.

## The Bulkhead

It is a limit of simultaneous calls for each dependency. The name comes from the walls that divide the hull of a ship: water in one part does not sink the rest.

To choose the number, use the same calculation: 50 calls per second × 0.05 s = 2.5. A limit of 5 leaves space.

## In resilience4j

```java
var breaker = CircuitBreaker.of("prices", CircuitBreakerConfig.custom()
    .slidingWindowSize(20)
    .minimumNumberOfCalls(10)
    .failureRateThreshold(50)
    .slowCallDurationThreshold(Duration.ofMillis(400))
    .slowCallRateThreshold(50)
    .waitDurationInOpenState(Duration.ofSeconds(2))
    .permittedNumberOfCallsInHalfOpenState(3)
    .build());

var bulkhead = Bulkhead.of("prices", BulkheadConfig.custom()
    .maxConcurrentCalls(5)
    .maxWaitDuration(Duration.ZERO)
    .build());

Supplier<String> price = Decorators.ofSupplier(remote)
    .withCircuitBreaker(breaker)
    .withBulkhead(bulkhead)
    .withFallback(
        List.of(CallNotPermittedException.class, BulkheadFullException.class),
        e -> lastKnownPrice())
    .decorate();
```

**Mind the order.** In `Decorators`, the last one added stays outside. If the bulkhead stays inside the breaker, each refusal by the bulkhead counts as a failure of the service. I sent 60 calls to a service that was **healthy**:

| Order | Result |
|---|---|
| `withBulkhead` and then `withCircuitBreaker` | the breaker **opened**, without any error in the service |
| `withCircuitBreaker` and then `withBulkhead` | the breaker stayed closed |

With retries there is also a difference. With the retry outside the breaker, it opened after 10 real calls. With the retry inside, only after 30.

## Defaults That Surprise

| Setting | Default |
|---|---|
| Minimum of calls before deciding | 100 |
| Time for a call to be considered slow | 60 s |
| Time open | 60 s |

With a minimum of 100, a service with little traffic can fail for a long time without opening anything. In my test, with a minimum of 10, there were 9 failures in 9 calls and it was still closed.

## Trade-offs

- **An open breaker is still an error for the user.** Decide what to show: an old value with a warning, or a clear message. An old price shown as current can be worse than an error.
- **Bulkheads leave capacity idle**, because each dependency has its own part.
- **A breaker for each dependency**, never one for all.
- **Only count errors of the service.** A `404` or invalid data is not a failure of the dependency: use `ignoreExceptions` or `recordExceptions`.

## Interview Questions

- How does a slow service A stop requests to B, which is healthy?
- Why was a timeout of 500 ms not enough with 20 threads and 50 calls per second?
- What can happen if the bulkhead is inside the circuit breaker?
- How does an open breaker help the service that failed?

## References

- [Release It! Second Edition: Design and Deploy Production-Ready Software](https://pragprog.com/titles/mnee2/release-it-second-edition/) — Michael Nygard, Pragmatic Bookshelf, 2018
- [CircuitBreaker](https://martinfowler.com/bliki/CircuitBreaker.html) — Martin Fowler
- [resilience4j: CircuitBreaker](https://resilience4j.readme.io/docs/circuitbreaker) — resilience4j documentation
- [Netflix/Hystrix](https://github.com/Netflix/Hystrix) — Netflix (archived; in maintenance mode since 2018)
