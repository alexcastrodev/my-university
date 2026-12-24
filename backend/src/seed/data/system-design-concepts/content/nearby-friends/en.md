---
version: 1.1
updatedAt: 2026-12-24
title: "Designing Nearby Friends"
description: "With 10 million people connected, 14 million warnings per second. Asking every 30 seconds, 333 thousand reads. The arithmetic decides the design of nearby friends, and privacy decides what is stored."
difficulty: Advanced
readingTime: 5
tags:
  - Geospatial
  - Real-Time Systems
  - Messaging
  - WebSockets
prerequisites:
  - "Designing a Proximity Service"
  - "Pub/sub messaging"
related:
  - label: "Designing a Proximity Service"
    slug: proximity-service
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence"
    slug: scaling-real-time-messaging-ordering-and-fan-out
---

## Overview

An application shows which friends are close, and updates while they walk. Shops stay still; people do not. The first idea is to warn each friend at each movement.

With 10 million people connected, one position every 30 seconds and 400 friends, 10% of them connected:

`10,000,000 / 30 x 40 = 13.3 million warnings per second`

This lesson shows that asking from time to time does the same with **40 times fewer** requests, and what to do before reaching this size.

I ran the tests with PostgreSQL 18 and Redis 8, with 20 connections.

## How Much Do You Have?

| People connected | Positions per second |
|---|---|
| 10 thousand | 333 |
| 1 million | 33 thousand |
| 10 million | 333 thousand |

And how many one machine accepted:

| | Positions per second |
|---|---|
| PostgreSQL, without a spatial index | 57 thousand |
| PostgreSQL, with a spatial index | 59 thousand |
| Redis, `SET` with expiration | **175 thousand** |

In PostgreSQL I turned off the wait for the disk (`synchronous_commit = off`), since losing the last position is not a problem. It is often said that the spatial index makes these writes impossible. In this short test, with 200 thousand people, it made no difference.

So up to about 1 million people connected, a common database can be enough.

## The Design

You do not need to search "who is near". You already know the friends. Just look at **where each one is**:

```mermaid
flowchart LR
    A["Ana's phone"] -->|"position every 30 s"| S["Server"]
    S -->|"SET loc:ana, expires in 10 min"| R[("Redis")]
    S -->|"MGET of the 40 friends"| R
    S -->|"those up to 5 km"| A
```

In the same request, Ana sends her position and receives that of her friends. Reading 40 positions took **0.1 ms**: they are still 40 positions, but in a single trip. There is no spatial index, no open connection and no queue.

The expiration solves the disconnected ones: whoever does not send for 10 minutes disappears alone.

## When to Warn

If the screen needs to move in real time, such as a delivery arriving, open a WebSocket and publish on a channel **only while somebody is looking**. Following one delivery person is one channel and one or two people watching. It is a different problem from 400 friends.

## Spending Less

The best saving is on the phone, and it saves battery:

- **Did not move?** Do not send. The operating system warns of movements above a distance that you choose.
- **Is far from all the friends?** Send every 5 minutes. A friend 300 km away will not arrive in 30 seconds.
- **Application closed?** Stop.

## Privacy

Here an error puts people in danger. It is a list of requirements, and not of improvements:

- **Turned off by default**, and chosen friend by friend.
- **With a deadline**: "share for 1 hour".
- **Check on reading.** If Ana removed Bia now, Bia cannot see the next position.
- **Give the approximate distance** ("about 2 km"), and not the coordinates. With three exact distances, anybody calculates the place on a map. Round the position **before** calculating.
- **Do not keep the history** if the product does not need it. What does not exist does not leak.

## Trade-offs

- **Asking every 30 seconds**: simple and light, and up to 30 seconds late.
- **Warning**: immediate, and the number of warnings multiplies by the friends.
- **Position only in memory**: fast, and a failure erases everything until the next sending. Here this is acceptable.

## Interview Questions

- Why does warning each friend cost 40 times more?
- Why is a spatial index not necessary here?
- How does a disconnected friend leave the list?
- How do you discover somebody's address with only distances?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 2, "Nearby Friends"](https://bytebytego.com)
- [Redis Documentation — Pub/Sub](https://redis.io/docs/latest/develop/pubsub/)
- [IETF, "RFC 6455 — The WebSocket Protocol"](https://datatracker.ietf.org/doc/html/rfc6455)
- [TechCrunch — "Facebook Launches Nearby Friends" (2014)](https://techcrunch.com/2014/04/17/facebook-nearby-friends/)
