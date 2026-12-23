---
version: 1.0
updatedAt: 2026-12-23
title: "Gray Failure: When the Dashboard Is Green and the Users Complain"
description: "A server that fails fast received 63% of the traffic, with 10 out of 10 healthy on the dashboard. Why the health check does not see it, and how to detect a failure from the side of whoever is calling."
difficulty: Advanced
readingTime: 9
tags:
  - Reliability
  - Observability
  - Load Balancing
  - Distributed Systems
prerequisites: []
related:
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Gossip and Failure Detection with SWIM"
    slug: gossip-and-failure-detection-with-swim
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
---

## Overview

A server that dies is easy: it stops answering, leaves the load balancer, another one takes its place. Systems are designed for this.

The difficult one is the server that **does not die**. It answers the health check, appears green on the dashboard, and fails or takes ages with real requests. A disk that got slow, a network card that loses 1% of the packets, a full connection pool, an expired credential.

A 2017 Microsoft paper named this **gray failure**, and pointed out what these cases have in common: **differential observability**. The one who checks sees one thing, and the one who uses sees another.

```mermaid
flowchart LR
    C["Users"] -->|"20% errors"| B["Server"]
    H["Health check"] -->|"200 OK"| B
```

## Why the Health Check Does Not See

The check asks "is the process up?". The user asks "can you make my purchase?". They are different questions, and go through different paths: the first does not touch the database, the disk or the external service.

The temptation is to make the check test everything. Be careful: if it queries the database and the database slows down for a moment, **all** the servers become unhealthy at the same time, and the load balancer removes them all. A small slowness becomes a total outage.

So keep the simple check, for what it does well, and look for the gray failure in another place.

## The Failure That Attracts Traffic

I simulated 10 servers with 20,000 requests. A normal one takes 20 ms. One of them has a defect: it fails in 1 ms. The check says that all are healthy:

| Balancing | Healthy on the dashboard | Errors |
|---|---|---|
| no defect | 10 of 10 | 0% |
| round robin | 10 of 10 | 10% |
| **fewest open connections** | 10 of 10 | **63.4%** |

Sending to whoever has the fewest open connections is usually better than taking turns. Here it was a disaster. Whoever fails in 1 ms is always free, so it always looks like the best choice, and the server with the defect swallowed almost two thirds of the traffic. It is a **black hole**.

With a defect of the other type, one that takes 1 second to answer:

| Balancing | p50 | p99 |
|---|---|---|
| no defect | 20 ms | 23 ms |
| round robin | 20 ms | **1,000 ms** |
| fewest open connections | 20 ms | 28 ms |

Now it was the opposite: the slow one accumulates connections, and is avoided on its own. The same algorithm protects against one defect and makes the other worse.

And look at the p50: it did not change in any. The average and the median hide a problem in 1 out of 10.

## Ask Whoever Is Using It

If only the one who uses sees it, use what they see. The caller already knows how each response went. The load balancer notes the last 20 of each server, and whoever has half of them bad leaves for a few seconds:

| | Errors |
|---|---|
| fewest connections | 63.4% |
| fewest connections, plus removal by results | **0.2%** |

This is called **outlier detection** or passive health check, and Envoy, the service meshes and many load balancers have it ready. It is usually off.

Two limits are mandatory:

- **A maximum of servers removed**, for instance 30%. If the problem is in the database, they all look bad, and removing them all makes everything worse.
- **Return little by little.** After the time, let it receive a few requests before trusting it again.

In my test with the slow server, the removal took it from 10% to 1% of the traffic, and the p99 stayed at 1 second. To discover that it is slow, you need to wait for the slow responses. Against slowness, a short timeout and hedged requests help more: see `retries-backoff-and-hedged-requests`.

## See It on the Dashboard

- **Separate by instance.** The error rate of the service says 2%. By instance, it is 0% in nine and 20% in one. The same goes for zone, version and customer.
- **Compare each one with its siblings.** "Is this one different from the others?" finds more than a fixed limit.
- **Measure from the outside.** A robot that makes a real purchase every minute sees what the user sees.
- **Measure at the caller.** What does not even reach the server does not appear in its metrics.
- **Believe the complaints.** If the dashboard is green and the users complain, the dashboard is wrong.

## Trade-offs

- **Removing automatically can remove a healthy one.** With few requests, 10 errors can be luck, or one customer sending something invalid. Count only errors that are the server's fault (5xx and timeouts, not 4xx).
- **It requires volume.** A service with 1 request per minute does not have enough data. Use the external robot.
- **A small service, with 2 instances, gains little.** Removing one is removing half.
- **Restarting solves it and erases the evidence.** Before that, take the instance out of the traffic, and keep it alive for whoever will investigate.
- **The dependency can also be gray.** The database, the DNS, the network between two zones. The question is the same: what does whoever uses it see?

## Interview Questions

- Why does a server with a green health check fail real requests?
- What happens with "fewest open connections" when a server starts to fail very quickly?
- What is the risk of making the health check test the database?
- Why should outlier detection have a maximum number of servers removed?
- How would you find an instance with a problem among 200, if the service's average is normal?

## References

- [Huang et al., "Gray Failure: The Achilles' Heel of Cloud-Scale Systems" (HotOS 2017)](https://www.microsoft.com/en-us/research/publication/gray-failure-achilles-heel-cloud-scale-systems/)
- [Dean and Barroso, "The Tail at Scale" (Communications of the ACM, 2013)](https://research.google/pubs/the-tail-at-scale/)
