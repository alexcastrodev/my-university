---
version: 1.1
updatedAt: 2026-12-24
title: Consistent Hashing
description: "Going from 10 to 11 servers, the simple rule changed the place of 90.8% of the keys, and consistent hashing 8.6%. How the ring works, why each server needs many points, and the error of using hash() from Python."
difficulty: Intermediate
readingTime: 6
tags:
  - Distributed Systems
  - Sharding
  - Caching
  - Load Balancing
  - Fundamentals
prerequisites:
  - Hash functions basics
  - Horizontal sharding / partitioning basics
related:
  - CAP Theorem
  - Distributed ID Generation
  - Caching Strategies and CDNs
  - Chord (peer-to-peer DHT)
---

## Overview

You have 10 cache servers and add one more. With the usual rule, `hash(key) % 10`, **90.8%** of the keys change server, and the cache is practically empty. With consistent hashing, only **8.6%** change.

Consistent hashing is a way to decide which server keeps each key, moving few of them when the number of servers changes. I measured with 200,000 keys.

## The Problem of the Simple Rule

The rule uses the remainder of the division by the number of servers. When the number changes, almost all the remainders change:

| Key with hash 17 | Server |
|---|---|
| `17 % 3` | 2 |
| `17 % 4` | 1 |

The key moved, and nothing about it changed.

## The Ring

Imagine the numbers in a circle. Each server has a position in it, given by its hash. Each key too. The key belongs to the first server found going forward.

```mermaid
flowchart LR
    A["A, position 10"] --> B["B, position 40"]
    B --> D["D, position 60 (new)"]
    D --> C["C, position 75"]
    C -.->|"closes the circle"| A
    K["key at 55"] -.->|"before C, now D"| D
```

When D enters at position 60, only the keys between 40 and 60 change, from C to D. The rest stays where it was.

## Many Points for Each Server

With one point per server, the parts are very different in size. The solution is to give many points to each one, called *virtual nodes*. With 10 servers, where 100% is the ideal part:

| Points per server | Fullest server | Emptiest server |
|---|---|---|
| 1 | 226% | 6% |
| 10 | 146% | 65% |
| 150 | 112% | 86% |
| 1,000 | 105% | 96% |

They also help when a server goes down. I removed one of the 10:

| Points per server | Who received its keys |
|---|---|
| 1 | one single neighbor received 100% |
| 150 | the 9 others, and the one that received the most got 14.6% |

With one point, the neighbor receives double the load and can go down too.

## The Code

```python
from bisect import bisect_left, insort
from hashlib import md5


def position(text):
    return int.from_bytes(md5(text.encode()).digest()[:4], "big")


class Ring:
    def __init__(self, points=150):
        self.points = points
        self.ring = []

    def add(self, node):
        for i in range(self.points):
            insort(self.ring, (position(f"{node}#{i}"), node))

    def remove(self, node):
        self.ring = [p for p in self.ring if p[1] != node]

    def node_for(self, key):
        i = bisect_left(self.ring, (position(key), ""))
        return self.ring[i % len(self.ring)][1]
```

Going from 10 to 11 servers with this code, 8.6% of the keys changed, and all of them went to the new server.

**Do not use `hash()` from Python here.** For text, it changes each time the program starts. I ran `hash("k1")` twice and received two different numbers. Each server of your application would have a different ring. Use a fixed function, such as MD5, which is good for this because there is no secret to protect.

## A Simpler Alternative

In **rendezvous hashing**, calculate the hash of each pair of server and key, and choose the server with the largest one. There is no ring and no virtual nodes. In my test, 9.1% changed and the fullest server had 102.5%. The cost is calculating one hash per server for each key, so it is good for tens of servers, and not for thousands.

## Where It Is Used

- **Cache clients**, such as those of Memcached.
- **Cassandra** and DynamoDB, to divide the data.
- **CDNs and load balancers**, to send the same address always to the same server.

Redis Cluster does something different: it has 16,384 fixed slots, and you move slots between servers.

## Trade-offs

- **It does not move the data.** It says where each key should be. In a database, someone needs to copy the 8.6%.
- **It does not solve a popular key.** One key with half of the traffic continues on one server.
- **More points**: more even, and a larger list. With 150 points and 10 servers, each search took 0.06 microseconds.
- **If the number of servers never changes**, the simple rule is enough.

## Interview Questions

- Why does `hash(key) % N` move almost everything when N changes?
- What problem do virtual nodes solve when a server goes down?
- From 10 to 11 servers, what part of the keys should move, and why?
- Why does consistent hashing not help with one very popular key?

## References

- [Wikipedia — Consistent hashing](https://en.wikipedia.org/wiki/Consistent_hashing) — overview, including the original Karger et al. (1997, MIT/Akamai) formulation
- Giuseppe DeCandia et al., ["Dynamo: Amazon's Highly Available Key-value Store"](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) (SOSP 2007) — introduces virtual nodes for load balancing
- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781491903063/) (O'Reilly, 2017) — Chapter 6, "Partitioning"
- [Wikipedia — Chord (peer-to-peer)](https://en.wikipedia.org/wiki/Chord_(peer-to-peer)) — a DHT built directly on the hash-ring model
