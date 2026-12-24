---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Metrics Monitoring and Alerting System"
description: "An alert without a waiting time fired 41 times in one day with a single real problem. With 5 minutes of waiting, once. What to measure, why averaging p99 lies, and the label that takes down the monitoring."
difficulty: Intermediate
readingTime: 5
tags:
  - Observability
  - Time-Series Data
  - Scalability
  - Alerting
prerequisites:
  - Message queues basics
  - Batch vs. stream processing
related:
  - {label: "Designing a Distributed Message Queue", slug: distributed-message-queue-design}
  - {label: "Batch Processing in Distributed Systems", slug: batch-processing-in-distributed-systems}
  - {label: "Message Brokers: Queues vs. Log-Based Streaming", slug: message-brokers-queues-vs-logs}
---

## Overview

I simulated one day of CPU use, with one measurement per minute, some quick peaks and **one** real problem of 30 minutes. An alert "above 90%" fired **41 times**. "Above 90% for 5 minutes" fired **once**.

After the tenth false alarm, nobody looks any more. This lesson shows how to collect, store and warn in a way that people continue to trust.

The results are from simulations in Node.js 24.

## The Design

```mermaid
flowchart LR
    A["Your services: /metrics"] -->|"collects every 15 s"| P["Prometheus"]
    P --> T[("Time series")]
    T --> G["Panels: Grafana"]
    T --> R["Alert rules"]
    R --> M["Alertmanager: groups and silences"]
    M --> H["The person on duty"]
```

Do not write your own: Prometheus and Grafana are free, and there are paid services.

And have an external monitor, outside your infrastructure. If everything falls together, the monitoring falls too and nobody warns.

## What to Measure

Start with what the **user** feels, in each service:

| | Question |
|---|---|
| Traffic | how many requests per second? |
| Errors | what fraction fails? |
| Latency | how long do the 1% slowest take? |
| Saturation | how much is left of memory, disk, connections? |

100% CPU with quick answers is not a problem. 20% CPU with 5% of errors is.

## Compression

A measurement is a time and a number: 16 bytes. In a series, almost everything repeats. Facebook (Gorilla) proposed keeping only the difference. I calculated the size with one measurement every 10 seconds for one day:

| Series | Bytes per measurement |
|---|---|
| Without compression | 16 |
| Almost never changes | **0.25** |
| Counter of requests | 2.14 |
| CPU with one decimal place | 6.90 |

This is why a specialized database keeps millions of series on a common machine.

## The Label That Takes Down Everything

Each combination of labels is a **new series**. 100 metrics on 1,000 servers are 100 thousand series. Put `user_id` in **one** metric, with 1 million users, and there are 1 million more.

Labels: method, route, status, region. Never: user, e-mail, order identifier, complete address with the parameters. These go into the [logs and traces](distributed-tracing-and-observability).

## The p99 Cannot Be Averaged

Server A answers in 10 to 20 ms, and server B, with problems, in 500 to 1,000 ms:

| Traffic of B | Average of the two p99 | Real p99 |
|---|---|---|
| 10% | 508 ms | **949 ms** |
| 0.5% | 509 ms | **20 ms** |

The average gave almost the same number in two opposite situations. Use **histograms**, which count how many requests fell into each time range, and can be added up:

```text
histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))
```

The same is valid for joining minutes into hours: keep the histogram, and not the p99.

## Alerts That Deserve Waking Somebody

```yaml
groups:
  - name: api
    rules:
      - alert: HighErrorRate
        expr: |
          sum(rate(http_requests_total{status=~"5.."}[5m]))
            / sum(rate(http_requests_total[5m])) > 0.05
        for: 5m
        labels:
          severity: page
        annotations:
          summary: More than 5% of the requests fail
```

- **`for: 5m`** ignores quick peaks.
- **Alert on the symptom** ("5% of the requests fail"), and not on each possible cause.
- **Every alert needs an action.** If the answer is "wait for it to pass", delete it.
- **Two levels**: wake somebody, or open a task for tomorrow.
- **Alert on absence.** If the service stops sending metrics, the rule above has no data and says nothing.

The next step is alerting by how much of the monthly error budget is being spent: see [SLOs](slos-slis-and-error-budgets).

## How Long to Keep It

15 seconds of detail for some weeks, and an average (with minimum and maximum) per hour for some years. The old data serve to compare months, and not to investigate a peak.

## Trade-offs

- **Collecting** (*pull*, as in Prometheus): discovers when a target disappears, and does not serve tasks that last seconds.
- **Sending** (*push*, as in OpenTelemetry): crosses networks and serves short tasks, and silence is ambiguous.
- **More detail**: you see quick peaks, and pay for more storage.

## Interview Questions

- Why does an alert need a waiting time?
- Why can you not average the p99 of two servers?
- What happens on putting `user_id` in a label?
- Who warns when the monitoring falls?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 5, "Metrics Monitoring and Alerting System"](https://bytebytego.com)
- [Prometheus Documentation — Data Model and Overview](https://prometheus.io/docs/concepts/data_model/)
- [Prometheus Blog — "Pull doesn't scale — or does it?"](https://prometheus.io/blog/2016/07/23/pull-does-not-scale-or-does-it/)
- [Pelkonen et al., "Gorilla: A Fast, Scalable, In-Memory Time Series Database" (VLDB 2015)](http://www.vldb.org/pvldb/vol8/p1816-teller.pdf)
