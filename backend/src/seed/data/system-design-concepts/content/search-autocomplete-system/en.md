---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Search Autocomplete System"
description: "For one letter, looking for the 5 most popular took 11.8 ms. With the answer ready, 0.1 ms, in a table of 12 MB. Autocomplete in PostgreSQL, the care on the screen, and when a specialized structure is worth it."
difficulty: Intermediate
readingTime: 5
tags:
  - Data Structures
  - Caching
  - Batch Processing
  - Scalability
prerequisites:
  - Trie data structure
  - Caching basics
related:
  - label: Caching Strategies and CDNs
    slug: caching-strategies-and-cdns
  - label: Batch Processing in Distributed Systems
    slug: batch-processing-in-distributed-systems
  - label: Load Balancing Strategies
    slug: load-balancing-strategies
---

## Overview

The user types `a` and wants the 5 most popular searches that start with it. In 1 million terms, about 60 thousand start with one given letter. Finding all and ordering took **11.8 ms**. With the answer calculated beforehand, **0.1 ms**.

It looks like little, but each person makes one request per key. This lesson shows a simple design that handles a lot of traffic.

I ran the tests with PostgreSQL 18 and 1 million terms, whose first letter varies between 16.

## The Calculation

10 million people, 10 searches per day, 20 letters each:

`10,000,000 x 10 x 20 / 86,400 = about 23,000 requests per second`

The first saving is not on the server. Wait 150 ms after the last key before asking (*debounce*). Those who type quickly make one or two requests, and not 20.

## The Simple Path

```sql
CREATE INDEX ON term (t text_pattern_ops);

SELECT t FROM term
WHERE t LIKE 'abc%'
ORDER BY n DESC LIMIT 5;
```

| Typed | Find and order | Answer ready |
|---|---|---|
| `a` | **11.8 ms** | 0.1 ms |
| `ab` | 1.2 ms | 0.2 ms |
| `abc` | 0.2 ms | 0.1 ms |
| `abcd` | 0.1 ms | 0.1 ms |

The problem is only in the short ones. From three letters on, the index is enough.

## The Answer Ready

Calculate beforehand the 5 best of each beginning with up to 4 letters:

```sql
CREATE TABLE prefix (p text PRIMARY KEY, top text[]);
```

It occupied 12 MB, including the index. It fits in the memory of each server, so the request does not even need to go to the database.

```mermaid
flowchart LR
    U["Types 'ab'"] --> C["Browser cache"]
    C --> S["Server: ready table in memory"]
    L["Searches of the day"] --> J["Job: count and choose the 5"]
    J -->|"exchange everything at once"| S
```

The interview answer is usually a **trie**, a tree of letters with the best ones in each node. It is the same idea: the answer calculated for each beginning. A table does this without new code. For typing errors and words in the middle, use [trigrams](full-text-and-vector-search-indexes) or a search engine.

## Updating

The popular ones change slowly. A job per day, or per hour, is enough: count, calculate everything in a new table and exchange. If the subject of the moment matters, give more weight to the last hours.

You do not need all the searches: with 1 in every 100 at random, the popular ones remain the same.

## On the Screen

**The answers can arrive out of order.** The user types `ab` and then `abc`. The answer of `abc` arrives first, and that of `ab` later, and covers it. Cancel the previous request (`AbortController`), or ignore the answer whose text is not the current one.

Also:

- Keep the previous list until the new one arrives, so that the screen does not blink.
- It must work with the keyboard and with a screen reader (the `combobox` pattern of WAI-ARIA).
- If the service falls, the search box continues to work. Autocomplete is a help.

## What Should Not Appear

The suggestions come from what people typed, and people type names, telephones and documents. Accept only terms typed by **many different people**, and keep a list of blocked words. One person repeating a search should not count many times: it is the way of planting a suggestion.

## Trade-offs

- **Answer ready**: very fast, and some hours old.
- **Calculate at the moment**: always current, and heavy with one letter.
- **Personalizing** by user helps, and prevents a cache for everybody.

## Interview Questions

- Why is one letter slower than four?
- How do you prevent an old answer from covering the new one?
- Why does *debounce* save more than a faster server?
- How can a suggestion reveal the data of a person?

## References

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 13, "Design A Search Autocomplete System"](https://bytebytego.com)
- [Prefixy Team, "How We Built Prefixy: A Scalable Prefix Search Service for Powering Autocomplete"](https://medium.com/@prefixyteam/how-we-built-prefixy-a-scalable-prefix-search-service-for-powering-autocomplete-c20f98e2eff1)
- [Elasticsearch Reference — Suggesters (completion suggester for search-as-you-type)](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/search-suggesters)
- [MDN Web Docs — `Cache-Control` header (`private`, `max-age`)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control)
