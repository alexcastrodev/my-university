---
version: 1.1
updatedAt: 2026-12-24
title: Caching Strategies and CDNs
description: "A popular key expired and 1,000 reads together became 1,000 trips to the database. With a lock, one. The caching patterns, how an old value stays in the cache, and what a CDN needs to know."
difficulty: Intermediate
readingTime: 7
tags:
  - Caching
  - Performance
  - CDN
  - Scalability
prerequisites:
  - HTTP request/response basics
  - Database read/write basics
related:
  - Consistent Hashing
  - Read/Write Splitting and CQRS-Lite
  - CAP Theorem
---

## Overview

A popular key expired in the cache, and 1,000 people asked for it at the same time. The database received **1,000** identical queries. With a small change, it received **one**.

A cache keeps a copy of the data in a faster place. It gives speed, and it charges a price: the copy can be old. This lesson shows the patterns and the two problems that appear most: many trips to the database and old values that do not leave.

I ran the tests with Redis 8.

## The Patterns

```mermaid
flowchart LR
    R["Read"] --> C{"In the cache?"}
    C -->|"yes"| V["Return"]
    C -->|"no"| D[("Database")]
    D --> P["Save in the cache with a deadline"]
    P --> V
```

| Pattern | How it works | Attention |
|---|---|---|
| **Cache-aside** (the drawing) | the application reads the cache and, if it is missing, the database | the most common, and the first read is slow |
| **Write-through** | writes to the database and to the cache together | each write is slower |
| **Write-behind** | writes to the cache, and to the database later | if the cache goes down before, the data is lost |

Start with cache-aside. Use write-behind only for what can be lost, such as a view counter.

## Many Trips to the Database

This is the problem of the beginning, called *cache stampede*. I sent 1,000 reads together for a key that had expired, and each query took 100 ms:

| How | Queries in the database |
|---|---|
| Simple cache-aside | 1,000 |
| With a lock in Redis | 1 |
| With one query per process, shared by whoever waits | 1 for each process |

```javascript
async function getUser(id) {
  const key = `user:${id}`;
  for (;;) {
    const cached = await redis.get(key);
    if (cached) return JSON.parse(cached);

    if (await redis.set(`${key}:lock`, '1', 'PX', 3000, 'NX')) {
      const user = await loadFromDatabase(id);
      const ttl = 3600 + Math.floor((Math.random() - 0.5) * 720);
      await redis.set(key, JSON.stringify(user), 'EX', ttl);
      await redis.del(`${key}:lock`);
      return user;
    }
    await sleep(20);
  }
}
```

Only the first one obtains the lock and consults the database. The others wait 20 ms and look again. If the first one dies, the lock disappears by itself in 3 seconds.

If the query takes more than 3 seconds, a second person can consult too. Here that is only one more query, so it does not matter.

**The deadline also has a random part.** I calculated 10,000 keys saved together for 1 hour: without the random part, all of them expire in the same second. With 10% more or less, at most 26 per second.

## The Old Value That Does Not Leave

When data changes, delete the key from the cache. The order matters, but neither order is perfect:

| Order | What I saw |
|---|---|
| Deletes from the cache, then writes to the database | someone reads in the middle and saves the old value again |
| Writes to the database, then deletes from the cache | a read that had already started saves the old value after the deletion |

Prefer the second: the interval is much smaller. And **always** use a deadline, because it is what corrects the rest. Without one, an old value can stay there forever.

Write-through does not solve this either. Two writes together can arrive at the cache in the opposite order.

## CDN

A CDN is a cache spread around the world, close to the users. The server says what it can keep, in the header:

```
Cache-Control: public, max-age=60, s-maxage=3600, stale-while-revalidate=30
```

- `max-age`: how long the browser keeps it, in seconds.
- `s-maxage`: how long the CDN keeps it.
- `stale-while-revalidate`: during this time, it can deliver the old copy while it fetches the new one.
- `private`: only the browser of that user can keep it.
- `no-store`: nobody keeps it.

**The dangerous error** is leaving a page with personal data as `public`. The CDN keeps the page of one user and delivers it to another. For what depends on login, use `private` or `no-store`.

For images, CSS and JavaScript, put a code of the content in the name (`app.3f9a.js`) and a deadline of one year. When the file changes, the name changes, and there is nothing to delete.

This part of the CDN follows the documentation: I did not measure it.

## Trade-offs

- **Longer deadline**: fewer queries, and older data. Decide for each type of data.
- **Cache is not the place of the truth.** The system needs to work, even if slowly, with the cache empty.
- **An empty cache after a restart** sends everything to the database at once. Test this before it happens.
- **Before adding a cache**, look at the query. Sometimes an index is missing.

## Interview Questions

- What happens in the database when a popular key expires?
- Why delete the key after writing to the database, and not before?
- Why put a random part in the deadline?
- What can happen if a page with personal data goes out with `public`?

## References

- [MDN — HTTP Caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching)
- Rajesh Nishtala et al., ["Scaling Memcache at Facebook"](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala) (NSDI 2013)
- [AWS — Caching Best Practices](https://aws.amazon.com/caching/best-practices/)
- [Cloudflare Learning Center — What is a CDN?](https://www.cloudflare.com/learning/cdn/what-is-a-cdn/)
