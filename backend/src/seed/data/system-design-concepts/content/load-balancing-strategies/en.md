---
version: 1.1
updatedAt: 2026-12-24
title: Load Balancing Strategies
description: "With one slow server among ten, round-robin made the average request take 28 s, and least connections 56 ms. How the algorithms compare, the difference between L4 and L7, and how to check the health of a server."
difficulty: Intermediate
readingTime: 7
tags:
  - Load Balancing
  - Scalability
  - Networking
  - Fundamentals
prerequisites:
  - HTTP request/response basics
  - Basic client-server networking
related:
  - Consistent Hashing
  - Caching Strategies and CDNs
  - CAP Theorem
---

## Overview

Ten servers receive the same traffic, and one of them is half as fast. With round-robin, the average request took **28 seconds**. With least connections, **56 milliseconds**. The servers were the same. Only the way of choosing changed.

A load balancer divides requests between servers. The aim is to divide the **work**, and not the number of requests. This lesson compares the ways to choose.

## The Algorithms

- **Round-robin**: one for each server, in order.
- **Weighted round-robin**: a server with weight 2 receives double.
- **Random**: any server.
- **Two random choices**: picks two servers and uses the one with fewer open requests.
- **Least connections**: uses the one with the fewest open requests among all.

I simulated 300,000 requests, with 10 servers at 80% of capacity. Of each 10 requests, 9 take 10 ms and 1 takes 200 ms.

| Algorithm | Average | 99% took up to |
|---|---|---|
| Random | 309 ms | 1,568 ms |
| Round-robin | 258 ms | 1,365 ms |
| Two random choices | 110 ms | 539 ms |
| Least connections | 54 ms | 381 ms |

And with one of the servers at half speed:

| Algorithm | Average | 99% took up to |
|---|---|---|
| Random | 28,596 ms | 509,577 ms |
| Round-robin | 28,351 ms | 519,298 ms |
| Two random choices | 121 ms | 651 ms |
| Least connections | 56 ms | 401 ms |

Round-robin continues to send one tenth of the traffic to a server that cannot handle it, and its queue grows without stopping. Weights solve this only if you know beforehand which server is slow.

**Two random choices** is almost as good and does not need to compare all the servers. This helps when there are many of them, or several balancers that do not talk to each other.

In nginx, the default is round-robin. Change it with one line:

```nginx
upstream orders {
    least_conn;
    server 10.0.0.1:8080 weight=2 max_fails=3 fail_timeout=10s;
    server 10.0.0.2:8080 max_fails=3 fail_timeout=10s;
}
```

For two random choices, use `random two least_conn;`.

## A Trap of Least Connections

A server with an error answers very quickly. So it always has few open requests, and receives more and more traffic. That is why the balancer also needs to look at errors, and not only at connections.

## L4 and L7

| | L4 (transport) | L7 (application) |
|---|---|---|
| Sees | address and port | path, headers, cookies |
| Can send `/api` to one group and `/images` to another | no | yes |
| Cost | lower | higher: it opens the TLS and reads the request |
| Balances | connections | requests |

The last line causes a surprise with HTTP/2 and gRPC. They keep one connection open for many requests. An L4 balancer chooses the server once, and all the requests go to the same one. For gRPC, use L7.

## Health Checks

```mermaid
flowchart LR
    C["Client"] --> LB["Balancer"]
    LB --> A["Server A"]
    LB --> B["Server B"]
    LB -.->|"removed: did not answer"| D["Server C"]
```

The balancer asks each server if it is well, and removes the one that does not answer.

- **Too shallow**: `/health` always answers `200`, even without a connection to the database.
- **Too deep**: `/health` consults the database. If the database becomes slow, **all** the servers leave together, and the site goes down completely.
- **Too fast**: one failure removes the server. Require about 3 in a row.

A good way is to check only what belongs to that server, such as "I finished starting" and "I am not shutting down".

The free nginx does not ask: it notices when real requests fail (`max_fails` and `fail_timeout`).

## Sticky Sessions

They always send the same user to the same server, usually with a cookie. They are necessary when the server keeps something in memory. The cost: the load is no longer even, and when that server goes down, those users lose what was there. When possible, keep the session in Redis or in the database.

## Trade-offs

- **Round-robin** is enough when servers and requests are similar.
- **Least connections** is the best general choice, and needs to know the open requests.
- **L7** gives more control and costs more CPU.
- **The balancer is also a point of failure**: have at least two.

## Interview Questions

- Why does one slow server ruin the average with round-robin?
- Why can a server with errors attract traffic with least connections?
- Why does gRPC behind an L4 balancer overload one server?
- What is the danger of a health check that consults the database?

## References

- [NGINX Documentation — Load Balancing](https://docs.nginx.com/nginx/admin-guide/load-balancer/http-load-balancer/)
- [AWS — Elastic Load Balancing: Application, Network, and Gateway Load Balancers](https://aws.amazon.com/elasticloadbalancing/)
- [Google Cloud Architecture Center — Load Balancing Overview](https://cloud.google.com/load-balancing/docs/load-balancing-overview)
- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly, 2nd Edition) — Chapter 6, "Partitioning" (touches on request routing and hot spots)
