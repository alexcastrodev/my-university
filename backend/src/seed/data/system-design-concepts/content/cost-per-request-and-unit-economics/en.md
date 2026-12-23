---
version: 1.0
updatedAt: 2026-12-23
title: "Cost per Request: Finding What Makes the Bill"
description: "Compressing the response spent 3 cents of CPU and saved 12 dollars of network, per million requests. How to divide the bill by the work done, and find out where optimizing is worth it."
difficulty: Intermediate
readingTime: 8
tags:
  - Cost
  - Performance
  - Capacity
  - Cloud
prerequisites: []
related:
  - label: "Investigating Performance with the USE Method"
    slug: performance-investigation-with-the-use-method
  - label: "Back-of-the-Envelope Capacity Estimation"
    slug: back-of-envelope-capacity-estimation
  - label: "Cloud vs. Self-Hosting, and When to Distribute at All"
    slug: cloud-vs-self-hosting-tradeoffs
---

## Overview

The cloud bill went from 4 to 6 thousand dollars. Is that bad? It depends: if the number of customers doubled, it is great news. The total does not say anything by itself.

The **cost per request** (or per order, per customer, per report) divides the bill by the work done. It answers three questions that the total does not: are we getting better or worse? Which feature costs more than it brings in? And where is it worth optimizing?

## The Calculation

```text
cost per request = cost per hour / requests per hour
```

A service costs 0.40 dollars per hour and answers 100 requests per second, 360,000 per hour. That is **1.11 dollars per million**. It is better to talk in millions, because the cost of one request has too many zeros for anyone to compare.

Include everything that exists because of it: machines, database, cache, traffic, logs, external APIs. The surprise is usually in the last three.

## An Example: Is Compressing Worth It?

An endpoint returns a list of 1,000 products, 164 KB of JSON. I measured the CPU time of `gzip` at three levels, and applied the public prices of AWS in N. Virginia, in December 2026: 0.04048 dollars per vCPU-hour (Fargate) and 0.09 per GB sent to the internet.

Per **million** requests:

| Compression | Size | CPU per response | CPU | Network | Total |
|---|---|---|---|---|---|
| none | 164 KB | 0 | $0.00 | $14.72 | **$14.72** |
| level 1 | 42 KB | 0.62 ms | $0.01 | $3.82 | **$3.83** |
| level 6 | 31 KB | 3.07 ms | $0.03 | $2.75 | **$2.79** |
| level 9 | 30 KB | 6.50 ms | $0.07 | $2.69 | **$2.76** |

- Compressing spends 3 **cents** and saves 12 **dollars**. Someone who looks only at the CPU chart would turn it off.
- From level 6 to 9, the CPU doubles to save 6 cents. It is a tie, and the user waits 3 ms more.
- And there is a better question: does anyone read 1,000 products? With 20 per page, the response has 3 KB, or less than 1 compressed. **The cheapest request is the one that does less.**

The calculation changes with the prices. Inside the same network, where traffic is free or almost, compressing may be a waste. Do the calculation again with yours.

## Idle Machines

The other half of the bill is not in the code. The same machine, at 0.40 dollars per hour, could answer 1,000 requests per second:

| Average use | Requests per second | Cost per million |
|---|---|---|
| 10% | 100 | $1.11 |
| 30% | 300 | $0.37 |
| 60% | 600 | $0.19 |

Making the code twice as fast in the first line saves **nothing**, if the machine continues to be the same. The gain only appears in the bill when you turn something off: fewer instances, smaller instances, or automatic scaling.

But do not aim for 100%. Near the limit, the queue grows and latency explodes: see `queueing-theory-for-backend-developers`. And part of the slack is there on purpose, to survive the loss of a zone.

## Where to Look First

In the order in which it usually pays off:

1. **What nobody uses.** Test environments on at night, disks with no machine, old snapshots.
2. **Logs and metrics.** One log line per request, 1 KB, with a million requests, is 1 GB. Ingestion usually costs more than storage.
3. **Traffic.** To the internet, and between zones.
4. **Idle machines.** The table above.
5. **Database.** Queries that read a lot, and replicas that nobody reads.
6. **Code.** With a profiler, in the endpoint that weighs the most.

Most people start with the last one, because it is the most fun.

## How to Measure in Practice

- **Tag everything** with service and environment. Without this, the bill is a single number.
- **One chart**: daily cost divided by daily requests, per service. Look at the trend, and not at the value.
- **Compare before and after a deploy**, just as you do with latency.
- **For a shared database**, divide by the total time of the queries of each service. It is approximate, and good enough.

## Trade-offs

- **Your time also costs.** An engineer for a week to save 50 dollars a month does not pay for itself in years. Do the calculation before starting.
- **The average hides.** One customer with 100 times more data may consume the profit of the others. If you can, measure per customer.
- **Cheap and fragile is expensive.** Cutting the replica saves until the day of the failure. Compare with the cost of being stopped.
- **Prices change**, and so do discounts. Keep the measures (ms, KB) separate from the prices, so that redoing the calculation takes a minute.
- **Do not make it a goal by itself.** The cost per request goes down if you receive many useless requests. Follow it together with something that matters to the business, such as orders.

## Interview Questions

- The cloud bill went up 50%. How do you find out whether this is a problem?
- When does compressing a response not pay off?
- You made an endpoint twice as fast and the bill did not change. Why?
- How would you divide the cost of a database shared by five services?
- What is the risk of aiming for 90% CPU use to save money?

## References

- [FinOps Foundation: Unit Economics](https://www.finops.org/framework/capabilities/unit-economics/)
- [AWS Fargate Pricing](https://aws.amazon.com/fargate/pricing/)
- [Amazon EC2 On-Demand Pricing: Data Transfer](https://aws.amazon.com/ec2/pricing/on-demand/)
