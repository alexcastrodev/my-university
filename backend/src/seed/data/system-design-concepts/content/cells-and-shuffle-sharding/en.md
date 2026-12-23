---
version: 1.0
updatedAt: 2026-12-23
title: "Cells and Shuffle Sharding"
description: "One customer sends a request that brings down every server it touches. In a simulation, giving each customer a random pair out of 8 servers reduced those left without service from 25% to 3.6%, and 5 out of 100, to practically zero. How to divide so that a failure does not reach everybody."
difficulty: Advanced
readingTime: 7
tags:
  - Resilience
  - Scalability
  - Distributed Systems
  - Architecture
prerequisites:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
related:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
  - label: "Metastable Failures and Load Shedding"
    slug: metastable-failures-and-load-shedding
  - label: "Multi-Region Architecture and Disaster Recovery"
    slug: multi-region-architecture-and-disaster-recovery
---

## Overview

Eight identical servers behind a balancer survive the loss of one. They do not survive a request that **brings down whoever answers it**: the client repeats it, the balancer sends it to the next server, and in seconds all eight are down.

Redundancy protects against independent failures. Against a failure that follows the customer (a poison request, an abuse, a corrupted record), what protects is **limiting how many servers each customer reaches**. The measure is the blast radius: how many customers feel the problem of one.

## Three Ways of Dividing

One customer brings down all the servers it uses. The simulation counted, among 20,000 customers, how many were left **without any** good server:

| Division | Without service | With part of the servers |
|---|---|---|
| everybody on all 8 | 100% | 0% |
| 4 fixed groups of 2 | 25% | 0% |
| **random pair out of 8** | **3.6%** | 43% |
| 20 fixed groups of 5, out of 100 | 5% | 0% |
| **5 random out of 100** | **0.000%** | 23% |

The last two rows use the same 100 servers and give the same 5 to each customer. Only the way of choosing changes.

## Shuffle Sharding

With fixed groups, whoever is in the group of the problem loses everything. With a draw, two customers rarely receive **the same** servers. With 8 servers in pairs there are 28 combinations, so 1 in 28 (3.6%) shares both. With 5 out of 100 there are more than 75 million.

```java
static List<Server> shard(String customerId, List<Server> servers, int size) {
    var copy = new ArrayList<>(servers);
    Collections.shuffle(copy, new Random(stableHash(customerId)));
    return copy.subList(0, size);
}
```

The same customer always receives the same servers. When the list of servers changes, this simple version moves almost everybody. Rendezvous hashing (for each server, compute `hash(customer, server)` and take the largest ones) moves only those affected.

Route 53, the DNS of AWS, uses the technique with 2,048 virtual servers, 4 for each domain. There are 730 billion combinations, enough for each domain to have its own. An attack on one domain does not reach another completely.

## It Only Works If the Client Repeats

43% of the customers in the third row lost one of their two servers. If the request fails and nobody tries the other, it is lost:

| Division | Requests lost **without** repeating |
|---|---|
| 4 fixed groups of 2 | 25.0% |
| random pair out of 8 | **25.0%** |

Exactly the same. Shuffle sharding does not reduce the total of the damage: it spreads it in small pieces, which a retry solves. Without a short timeout, health checks and a retry **inside the shard**, there is no gain.

The retry cannot leave the shard. If the balancer, wishing to help, sends the poison request to the other servers, the isolation is over.

## Several Problems at the Same Time

| 3 bad customers | Without service |
|---|---|
| 4 fixed groups of 2 | 60% |
| random pair out of 8 | 29% |
| 20 fixed groups of 5, out of 100 | 14% |
| 5 random out of 100 | **0.003%** |

With few servers, the gain runs out quickly. The technique improves with the number of servers, not only with the size of the shard.

## Cells

Shuffle sharding isolates servers **without state**. But if they all use the same database, the database is the failure of everybody.

A **cell** is a complete copy of the system, with application, queue and database, for a part of the customers. No cell calls another. In front, there is only a thin router that knows where each customer lives.

```mermaid
flowchart LR
  C[Customers] --> R[Router: customer to cell]
  R --> A[Cell 1: app, queue, database]
  R --> B[Cell 2: app, queue, database]
  R --> D[Cell 3: app, queue, database]
```

What is gained, besides the isolation:

- **Deploy by cell.** A bad version reaches 1 cell, and stops there.
- **A known limit.** You test a cell up to the maximum. To grow, you add cells, instead of discovering a new limit in production.
- **Room for large customers**, with a cell only for them.

And what is paid: operating N databases, moving customers between cells without stopping, and queries that cross everybody. The router is the only thing in common, so it has to be the simplest part: a table in memory, which continues to work if its source falls.

## Where to Start

1. **Limit by customer** (rate limit, number of connections). It solves most noisy neighbors, and is cheap.
2. **Separate queues or pools** for those who can hurt the others.
3. **Shuffle sharding** in the workers and queues without state.
4. **Cells**, when an outage of everybody costs more than operating several copies.

## Trade-offs

- **Less sharing, more idle capacity.** Each shard needs slack for its own peaks. A large customer may not fit in 2 servers.
- **It is harder to diagnose.** "1% of the customers with errors" does not appear in the general average. Measure by shard and by cell.
- **It does not protect against what is common**: a configuration sent everywhere at once, an expired certificate, the DNS.
- **Cells almost empty cost a lot.** With 3 cells, each failure still reaches a third. It begins to be worth it with many.

## Interview Questions

- A request brings down the process that handles it. Why does adding servers not help?
- With shuffle sharding, the same number of requests fails as with fixed groups. Where is the gain?
- How would you move a customer from one cell to another without stopping it?
- The router of the cells is a single point of failure. How do you make it acceptable?

## References

- [Colm MacCárthaigh, "Workload isolation using shuffle-sharding", Amazon Builders' Library](https://aws.amazon.com/builders-library/workload-isolation-using-shuffle-sharding/)
- [AWS Well-Architected: Reducing the Scope of Impact with Cell-Based Architecture](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/reducing-scope-of-impact-with-cell-based-architecture.html)
- [Slack Engineering: Slack's Migration to a Cellular Architecture](https://slack.engineering/slacks-migration-to-a-cellular-architecture/)
