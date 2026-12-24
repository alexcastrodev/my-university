---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Real-Time Gaming Leaderboard"
description: "With 5 million players, discovering the position of somebody in the middle took 36.7 ms in PostgreSQL and 0.1 ms in Redis. The top 10 is easy in both. Ties, weeks, millions of players and cheating."
difficulty: Intermediate
readingTime: 5
tags: [Caching, Data Structures, Real-Time Systems, Scalability]
prerequisites: ["Caching Strategies and CDNs", "Sorted set / skip list basics"]
related:
  - {label: "Caching Strategies and CDNs", slug: caching-strategies-and-cdns}
  - {label: "Consistent Hashing", slug: consistent-hashing}
  - {label: "Read/Write Splitting and CQRS-Lite", slug: read-write-splitting-and-cqrs-lite}
---

## Overview

A leaderboard answers two questions: "who are the 10 best?" and "what is my position?". They look the same. With 5 million players:

| | PostgreSQL 18, with an index | Redis 8 |
|---|---|---|
| The 10 best | 0.3 ms | 0.2 ms |
| Position of somebody at the top | 0.2 ms | |
| Position of somebody in the middle | **36.7 ms** | **0.1 ms** |

The second question is the difficult one. This lesson explains why, and shows what to do before and after Redis.

## Why the Position Is Expensive

The index is ordered, so the 10 best are at one end. The position, however, is a **count**: how many have more points? For somebody in the middle, there are 2.5 million rows.

```sql
SELECT count(*) FROM score WHERE points > 500000;
```

For a game with 50 thousand players, this costs very little. Stay in the database that you already have.

## With Redis

A *sorted set* keeps the members in order and also knows how many there are in each stretch, so the position does not need to count one by one:

```text
ZINCRBY week:52 10 ana
ZREVRANGE week:52 0 9 WITHSCORES
ZREVRANK week:52 ana
```

The three commands: add 10 points, the 10 best, and my position (starting from zero). The 5 million players took 134 MB in Redis 8.12.

```mermaid
flowchart LR
    J["Game server: match ended"] --> D[("PostgreSQL: matches")]
    D --> W["Worker"]
    W -->|"ZINCRBY"| R[("Redis: positions")]
    A["Application"] -->|"top 10, my position"| R
```

The database keeps the matches, and Redis only the positions. If Redis is lost, redo it from the matches.

`ZINCRBY` repeated adds twice. If the worker can process the same match again, save the **total** with `ZADD`, calculated in the database.

## Ties

Three players with 100 points came out in this order: `zeca`, `bia`, `ana`. With equal points, Redis uses the **name**, backwards. Nobody accepts losing because of the alphabet.

The usual rule is: whoever arrived first wins. Put the time inside the score:

`score = points x 10,000,000 + seconds remaining until the end of the week`

Redis keeps the score as a 64-bit decimal number, exact up to about 9 quadrillion. With this formula there is space for 900 million points.

## Weeks and Countries

One key for each leaderboard: `week:52`, `week:52:br`. On changing the week, a new key starts empty, without deleting anything at midnight. Put an expiration on the old ones.

"Among my friends" does not need any of this: search for the points of 200 friends and order them in the application.

## Hundreds of Millions

One Redis handles tens of millions. If you need more, divide by **range of points**: 0 to 999 in one, 1,000 to 1,999 in another. The position is the one in my range plus the quantity of the ranges above.

Or ask what the player wants to know. The number 48,312,907 does not say anything. "**You are among the 12% best**" does, and only needs a table with how many players there are in each range of points, updated every minute.

## Cheating

The points come from the **game server**, and never from the application. Any request sent by the phone can be forged. Check also the impossible: 500 victories in one hour.

## Trade-offs

- **PostgreSQL**: nothing new to maintain, and the position gets expensive with millions.
- **Redis**: immediate position, and a second place that needs to match the first.
- **Approximate position**: very cheap, and does not serve to give prizes.

## Interview Questions

- Why is the top 10 cheap and my position expensive?
- How does Redis break ties, and how do you change it?
- Why use one key per week?
- When is "among the 12% best" better than the exact number?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 10, "Real-Time Gaming Leaderboard"](https://bytebytego.com)
- [Redis Documentation — Sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/)
- [Redis Documentation — Scaling with Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/)
- [AWS Database Blog — Building a real-time gaming leaderboard with Amazon ElastiCache for Redis](https://aws.amazon.com/blogs/database/building-a-real-time-gaming-leaderboard-with-amazon-elasticache-for-redis/)
