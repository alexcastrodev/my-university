---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a URL Shortener"
description: "Counting clicks in the same row, PostgreSQL handled 5 thousand per second. Adding up in memory first, the limit disappeared. The design of a link shortener, with the calculations, the code, the cache and the redirection."
difficulty: Beginner
readingTime: 5
tags:
  - API Design
  - Data Modeling
  - Caching
  - Scalability
prerequisites:
  - REST APIs
  - Base62 / hashing basics
related:
  - label: "Distributed ID Generation"
    slug: distributed-id-generation
  - label: "Caching Strategies and CDNs"
    slug: caching-strategies-and-cdns
  - label: "Rate Limiting"
    slug: rate-limiting
---

## Overview

A link shortener has two operations: save an address and redirect. The table is small and the search is by key. The difficulty appears where almost nobody looks: **the click counter**. When a link becomes famous, all the clicks want to change the same row.

I ran the tests with PostgreSQL 18 and 20 connections.

## The Calculation Before the Drawing

Suppose 100 million new links per day and 10 reads for each write:

| | Calculation | Result |
|---|---|---|
| Writes | 100 million / 86,400 s | 1,160 per second |
| Reads | 10 times | 11,600 per second |
| In 10 years | 100 million x 3,650 | 365 billion links |
| Space, with 100 bytes each | | 36.5 TB |

Most real projects have a thousand times less. Then one PostgreSQL is enough, and the rest of this lesson becomes two pages.

## The Design

```mermaid
flowchart LR
    U["Browser"] -->|"GET /zn9edcu"| A["Server"]
    A --> C[("Cache")]
    C -->|"not found"| D[("Database")]
    A -->|"302 + address"| U
    A -.->|"click, later"| Q["Queue or memory"]
    Q -.-> S[("Statistics")]
```

```sql
CREATE TABLE short_urls (
  code       text PRIMARY KEY,
  long_url   text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

**The code.** Seven characters with letters and digits give 3.5 trillion combinations. Draw one and let the primary key refuse the repeated ones: see [Distributed ID Generation](distributed-id-generation).

**The cache.** A few links receive almost everything. In a simulation with a common distribution (Zipf) and 1 million links:

| Links in the cache | Accesses served |
|---|---|
| 0.1% | 52% |
| 1% | 68% |
| 10% | 84% |

As a link does not change, the cache is easy: there is nothing to update.

## 301 or 302

| | The browser remembers? | Clicks counted | You can change the destination |
|---|---|---|---|
| `301` permanent | yes | only the first of each person | no, for those who already visited |
| `302` temporary | no | all | yes |

Use `302`, with `Cache-Control: no-store`, if you want statistics or need to block a malicious link. With `301`, whoever has already opened it goes straight there, without passing through you.

## Counting the Clicks

| How | Clicks per second |
|---|---|
| `UPDATE ... SET clicks = clicks + 1` in the same row | 5,452 |
| `INSERT` of one row per click | 23,375 |
| Add up in memory and save every 100 ms | 777,000 |

In the first, each click waits for the previous one to release the row. In the last, if the server falls, up to 100 ms of clicks are lost. For statistics, it is almost always acceptable.

And never make the redirection wait for the counting.

## Security

This is the part that the interviews forget and that takes the service down:

- **Accept only `http` and `https`.** Without this, `javascript:` and `data:` enter.
- **Refuse your own domain**, so as not to create an endless circle.
- **Check against lists of malicious sites**, on creation and later. Shorteners are the favorite tool of those who send scams.
- **Limit creations** per user: see [Rate Limiting](rate-limiting).
- **The links are public.** Somebody will test codes. A drawn code makes it difficult, and does not protect a secret document.

## Trade-offs

- **Drawn code**: does not reveal the quantity nor the next one, and needs to deal with repetitions.
- **Code from a counter**: never repeats, and anybody walks through all the links.
- **302**: data about each click, and all the traffic passes through you.

## Interview Questions

- Why does a famous link stop the click counter?
- When does `301` harm the product?
- How many characters does the code need for 365 billion links?
- What do you check before accepting an address?

## References

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 8, "Design A URL Shortener"](https://bytebytego.com)
- [MDN Web Docs — Redirections in HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Redirections)
- [IETF RFC 9110 — HTTP Semantics, §15.4 Redirection 3xx](https://www.rfc-editor.org/rfc/rfc9110#name-redirection-3xx)
- [Google Search Central — Redirects and Google Search](https://developers.google.com/search/docs/crawling-indexing/301-redirects)
