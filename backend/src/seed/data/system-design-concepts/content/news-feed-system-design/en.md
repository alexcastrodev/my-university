---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a News Feed System"
description: "With 2 million posts, the feed calculated at the moment took 0.9 ms. When a simple query is enough, when to prepare the feed in advance, and the problem of the famous person with 1 million followers."
difficulty: Advanced
readingTime: 5
tags:
  - Fan-out
  - Caching
  - Scalability
  - Data Modeling
prerequisites:
  - Caching basics
  - Message queues basics
related:
  - label: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence"
    slug: scaling-real-time-messaging-ordering-and-fan-out
  - label: Caching Strategies and CDNs
    slug: caching-strategies-and-cdns
  - label: Object Storage and the Direct-Upload Pattern
    slug: object-storage-and-direct-upload
---

## Overview

The usual answer for "design a news feed" starts with a copy for each follower, queues and a graph database. I made the simplest version first: one query, in a table of 2 million posts, for somebody who follows 500 people. It took **0.9 ms**.

This lesson starts there, and shows when each more complicated step is worth it.

I ran the tests with PostgreSQL 18, with everything in memory.

## Step 1: Calculate When Reading

```sql
SELECT id FROM post
WHERE author IN (SELECT author FROM follow WHERE follower = 7)
ORDER BY id DESC
LIMIT 20;
```

The database goes through the most recent posts and stops at 20. Each post is saved **once**.

It gets worse when the people followed post little: the database needs to go through many posts of others to find 20. Then, search for the last ones of each author, with an index on `(author, id)`. In my test, this took 2.9 ms.

For most products, stop here, with a cache of some seconds.

## Step 2: Prepare When Publishing

Each person has a ready list. When somebody publishes, the identifier enters the list of each follower.

```mermaid
flowchart LR
    P["Ana publishes"] --> Q["Queue"]
    Q --> W["Workers"]
    W --> F1[("Feed of Bia")]
    W --> F2[("Feed of Carlos")]
    R["Bia opens"] --> F1
```

| | On reading | On publishing |
|---|---|---|
| Open the feed | 0.9 to 2.9 ms | **0.3 ms** |
| Publish, with 1 million followers | 1 row | 1 million rows, **1.3 s** |
| Space | one copy | one per follower |
| Unfollow, delete, block | immediate | need to clean the lists, or filter on reading |

## Step 3: Both

A famous person publishes and generates 1 million writes. If ten do it together, the queue is late and the feed of **everybody** is delayed.

- **Common people**: prepare on publishing.
- **Famous people**: do not distribute. On opening the feed, search for the last posts of the famous ones that the person follows and join them with the ready list.
- **Those who have not opened the application for weeks**: do not prepare. Calculate if they return.

The list keeps only identifiers, and only the most recent hundreds. The text and the like counts come at the moment, from the cache.

## Turning the Page

With `OFFSET`, I loaded the first page, 6 new posts arrived and I asked for the second:

| | Repeated on page 2 | Time at position 40,000 |
|---|---|---|
| `OFFSET 20` | **6 of 20** | 2.2 ms |
| Cursor: `WHERE id < last` | **0** | 0.1 ms |

Always use a cursor in lists that change.

## The Order

By date is simple and predictable. By relevance keeps people longer, and needs a second step: collect some hundreds of candidates, give each a score and order them.

Whichever it is, filter on **reading**: blocked people, deleted posts and those that became private. Do not trust a list prepared hours ago.

## Trade-offs

- **On reading**: little space and always right, and heavier with many people followed.
- **On publishing**: quick reading, and a lot of writing that perhaps nobody reads.
- **Mixed**: solves the famous ones, and there are two paths to maintain.

## Interview Questions

- When is a simple query enough?
- Why does a famous person delay the feed of the others?
- Why does `OFFSET` repeat posts?
- Somebody blocked a person. Which feed already prepared needs care?

## References

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 11, "Design A News Feed System"](https://bytebytego.com)
- Raffi Krikorian (Twitter), ["Timelines at Scale" — QCon San Francisco 2012](https://www.infoq.com/presentations/Twitter-Timeline-Scalability/)
- Meta Engineering, ["Serving Facebook Multifeed: Efficiency, performance gains through redesign"](https://engineering.fb.com/2015/03/10/production-engineering/serving-facebook-multifeed-efficiency-performance-gains-through-redesign/)
- Redis Documentation, ["Redis sorted sets"](https://redis.io/docs/latest/develop/data-types/sorted-sets/)
