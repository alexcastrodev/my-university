---
version: 1.1
updatedAt: 2026-12-24
title: "Distributed Tracing and Observability"
description: "The cart took 268 ms, and every call was fast. The trace showed 8 of them in a line. In parallel, 36 ms. How to follow one request through many services, and why saving 1% of them lost all 124 errors."
difficulty: Advanced
readingTime: 5
tags:
  - Observability
  - Distributed Systems
  - Microservices
  - Monitoring
  - Reliability
prerequisites:
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
  - label: "The API Gateway"
    slug: api-gateway
related:
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
  - label: "Designing a Metrics Monitoring and Alerting System"
    slug: metrics-monitoring-and-alerting-system
---

## Overview

The cart page is slow. The team of the prices shows its chart: "we answer in 30 ms". It is true. The team of the cart does not find anything either.

The trace of **one** request showed what no chart shows:

| | Time |
|---|---|
| Cart, asking for 8 prices **one after the other** | 268 ms |
| Cart, asking for the 8 **together** | **36 ms** |

Nobody was slow. The problem was in the **form** of the calls, and it only appears when somebody sees the whole request.

## Three Signals

| Signal | Answers | Example |
|---|---|---|
| **Metrics** | is something wrong? | errors rose to 3% |
| **Traces** | where? | in the call to the prices |
| **Logs** | why? | "connection refused" |

Use them in this order. And put the trace number in the logs, to jump from one to the other.

## How It Works

Each piece of work is a **span**: name, start, duration and who called it. All those of the same request have the same **trace number**. It travels between services in a header, defined by the W3C:

`traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`

The second part is the trace. The third, the span that called.

```mermaid
flowchart TB
    A["cart 268 ms"] --> B["price 1, 32 ms"]
    A --> C["price 2, 30 ms"]
    A --> D["... until 8"]
```

To see that there is no magic, this is the whole mechanism in Node.js:

```javascript
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

const current = new AsyncLocalStorage();
const id = (bytes) => randomBytes(bytes).toString('hex');

export function handle(req, work) {
  const match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-/.exec(req.headers.traceparent ?? '');
  const caller = { traceId: match?.[1] ?? id(16), spanId: match?.[2] };
  return current.run(caller, work);
}

export async function span(name, work) {
  const parent = current.getStore();
  const mine = { traceId: parent.traceId, spanId: id(8), parentId: parent.spanId };
  const start = performance.now();
  try {
    return await current.run(mine, work);
  } finally {
    console.log(JSON.stringify({ name, ...mine, ms: Math.round(performance.now() - start) }));
  }
}

export function call(url) {
  const { traceId, spanId } = current.getStore();
  return fetch(url, { headers: { traceparent: `00-${traceId}-${spanId}-01` } });
}
```

`AsyncLocalStorage` remembers which request each piece of code is in, without passing it as a parameter. In the test, the 9 spans of two services came out with the same trace.

**In production, do not write this.** Use OpenTelemetry, which does it automatically for HTTP, databases and queues in most languages, and sends to any tool: Jaeger, Grafana Tempo, Sentry, Datadog.

## Which Ones to Keep

Keeping all is expensive. I simulated 100 thousand requests, with 124 errors and 196 slow ones:

| | Kept | Errors kept | Slow ones kept |
|---|---|---|---|
| Drawing 1% at the **beginning** | about 1,000 | **0** | 4 |
| Deciding at the **end** | 1,339 | **124** | **196** |

The draw at the beginning does not know what is going to happen. Deciding at the end keeps every error, every slow one and 1% of the rest, for almost the same volume. It needs a collector (the OpenTelemetry Collector does it) that holds the spans in memory for some seconds.

With little traffic, keep 100% and move on.

## Where the Trace Breaks

- **Queues**: put the `traceparent` in the message. Otherwise a new trace begins on the other side.
- **A service without instrumentation** in the middle, which does not pass on the header.
- **Clocks**: if they differ, the child seems to start before the parent.

## What to Put in Each Span

What you would want to filter by in an incident: customer, version, region, type of payment. Traces accept values that vary a lot. Metrics do not: a metric with the user number creates a series for each one, and the invoice explodes.

And never passwords, tokens or personal data. The SQL text goes without the values.

## Trade-offs

- **Traces**: show the path, and cost storage and some processing.
- **Sampling at the beginning**: cheap, and loses the rare ones. **At the end**: keeps what matters, and needs one more piece.
- **A single application** benefits too: queries repeated in a loop appear at first sight.

## Interview Questions

- How can the page be slow if all the services are fast?
- What travels in the `traceparent` header?
- Why did the draw of 1% not keep any error?
- Why not put the user number in a metric?

## References

- [Sigelman, Barroso, Burrows, et al. — "Dapper, a Large-Scale Distributed Systems Tracing Infrastructure" (Google Technical Report, 2010)](https://research.google/pubs/dapper-a-large-scale-distributed-systems-tracing-infrastructure/)
- Charity Majors, Liz Fong-Jones, George Miranda, [*Observability Engineering*](https://www.oreilly.com/library/view/observability-engineering/9781492076445/) (O'Reilly, 2022)
- [OpenTelemetry Documentation — Traces](https://opentelemetry.io/docs/concepts/signals/traces/)
- [OpenTelemetry Documentation — Sampling](https://opentelemetry.io/docs/concepts/sampling/)
- [W3C Recommendation — Trace Context](https://www.w3.org/TR/trace-context/)
