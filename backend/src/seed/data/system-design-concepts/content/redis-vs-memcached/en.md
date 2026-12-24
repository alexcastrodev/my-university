---
version: 1.1
updatedAt: 2026-12-24
title: "Redis vs. Memcached: Choosing an In-Memory Cache"
description: "With the default configuration, Memcached served 542 thousand operations per second and Redis 198 thousand. With one option, Redis reached 537 thousand. What really differs between the two, and when each one makes sense."
difficulty: Intermediate
readingTime: 5
tags:
  - Caching
  - Redis
  - Memcached
  - Scalability
prerequisites:
  - Caching Strategies and CDNs
  - Basic hash table and consistent hashing concepts
related:
  - label: Caching Strategies and CDNs
    slug: caching-strategies-and-cdns
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: Rate Limiting
    slug: rate-limiting
---

## Overview

I measured the two on the same machine. Memcached served **542 thousand** operations per second, and Redis, **198 thousand**. Then I turned on one option of Redis, and it reached **537 thousand**.

The speed almost never decides. One request of your application will not notice the difference. This lesson shows what does decide.

I used Redis 8.12 and Memcached 1.6, with values of 100 bytes, 200 connections and 1 write for every 10 reads.

## The Numbers

| | Redis | Memcached |
|---|---|---|
| Operations per second, default | 198 thousand | **542 thousand** |
| With 4 network threads in Redis (`io-threads 4`) | 537 thousand | |
| 1 million keys of 100 bytes | 152 MB | 164 MB |
| Largest value, by default | 512 MB | 1 MB |

Memcached uses several threads from the start. Redis executes the commands in **one**, and since version 6 it can divide the network work.

The old idea that Memcached spends less memory did not appear in this test.

## One Command at a Time

As Redis executes one command at a time, a slow one stops everybody:

```mermaid
flowchart LR
    A["HGETALL with 3 million fields"] --> T["One thread"]
    B["PING"] -->|"waits"| T
    T --> R["PING answered in 220 ms"]
```

Avoid in production: `KEYS *`, reading a giant collection at once and long scripts. Use `SCAN` and `HSCAN`, which bring it in parts.

The same characteristic has a good side: each command is **atomic**. `INCR` never loses a sum.

## The Real Difference: What Each One Can Do

Memcached keeps a text and gives it back. Redis has types:

| Need | Redis | Memcached |
|---|---|---|
| Cache of pages and queries | yes | yes |
| Counter | `INCR` | `incr` |
| Change one field of an object | `HINCRBY` | read everything, change and save |
| Ranking | sorted set | no |
| Queue, publish messages | list, stream | no |
| Lock with a deadline | `SET key value NX PX 5000` | `add`, simpler |
| Keep after a restart | yes, if configured | no, in the common use |
| Replica and automatic change of server | yes | no |

If you need one of the last lines, the decision is made.

## What to Configure in Any Case

**A memory limit.** Redis comes without a limit, and grows until the system kills it. And its default, on reaching the limit, is to **refuse writes**. For a cache:

```conf
maxmemory 2gb
maxmemory-policy allkeys-lru
```

Memcached comes with 64 MB and deletes the least used.

**Expiry on each key**, with a little variation, so that they do not all expire together.

**Do not trust that the data will be there.** Without persistence, after a restart Redis came back with **zero** keys. If the application does not work with an empty cache, it is not a cache: it is a database without a backup.

**Do not expose it on the internet.** Use a password and a private network.

## Which One to Choose

- **Redis** for almost everybody: it does what the other does, and the day you need a ranking or a queue, it is already there.
- **Valkey** is a continuation of Redis 7.2 with a BSD license, compatible in the common commands. Many clouds offer it for a lower price.
- **Memcached** when you only need a simple cache, very large, and want to use many processors without configuring anything.
- **None**, if the database answers in 2 ms: a cache brings old data and one more system.

## Trade-offs

- **Redis**: many functions, and one slow command stops the others.
- **Memcached**: simple and fast, and only a cache.
- **My test** is of one machine and small values. Measure with yours.

## Interview Questions

- Why does a slow command affect all the users of Redis?
- What happens in Redis, by default, when the memory runs out?
- What do you lose by using Redis as the only place for a piece of data?
- When would you choose Memcached?

## References

- [Redis Documentation — Redis data types](https://redis.io/docs/latest/develop/data-types/)
- [Redis Documentation — Persistence (RDB and AOF)](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/)
- [Redis Documentation — Redis Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/)
- [Rajesh Nishtala et al. — "Scaling Memcache at Facebook" (NSDI 2013)](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)
- [Martin Kleppmann — "How to do distributed locking" (on Redlock's correctness gaps)](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html)
