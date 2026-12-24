---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Web Crawler"
description: "With a single queue, 100 workers attacked the same site at the same time. The design of a crawler: one queue per site, repeated addresses, 2 million of them in 2.4 MB, and the traps that never end."
difficulty: Advanced
readingTime: 5
tags:
  - Distributed Systems
  - Batch Processing
  - Fault Tolerance
  - Scalability
prerequisites:
  - HTTP/DNS basics
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
related:
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: Rate Limiting
    slug: rate-limiting
  - label: Batch Processing in Distributed Systems
    slug: batch-processing-in-distributed-systems
---

## Overview

A crawler downloads a page, finds the links and repeats. It fits in 20 lines. In my simulation, a site with 900 pages came first in the queue, and the **100 workers** went to it together. For the owner of the site, this is an attack.

The difficult part is not downloading. It is choosing **what** to download, and **when**. This lesson shows the design of a crawler that does not take down others nor get lost.

The tests are in Node.js 24.

## The Calculation

For 1 billion pages per month, with 500 KB each:

| | Result |
|---|---|
| Pages per second | about 400 |
| Traffic | 200 MB per second |
| Storage per month | 500 TB, without compression |

HTML compresses well, about 5 times or more. And keep only the text, if it is enough for you.

## The Design

```mermaid
flowchart TB
    F["Queues, one per site"] --> D["Download"]
    D --> P["Read the page"]
    P --> S[("Save")]
    P --> L["Extract links"]
    L --> N["Normalize"]
    N --> V{"Already seen?"}
    V -->|"no"| F
    V -->|"yes"| X["Ignore"]
```

## Respect the Sites

| | Requests at the same time to the same site |
|---|---|
| Single queue, 100 workers | **100** |
| One queue per site | **1** |

Each site has its own queue and a time of the next allowed visit. The workers pick up a site whose time has come, and not a page.

Other rules:

- **Read `robots.txt`** and obey it. It is a standard (RFC 9309).
- **Identify yourself** in the `User-Agent`, with an address for complaints.
- **If the site becomes slow or answers `429` or `503`, slow down.**
- **Do not download again what did not change**: send `If-None-Match` or `If-Modified-Since`, and receive `304`.

## The Same Page, Many Addresses

These four lead to the same page:

- `https://Example.com/a?b=2&a=1`
- `https://example.com:443/a?a=1&b=2#top`
- `https://example.com/a?a=1&b=2&utm_source=x`
- `https://example.com/x/../a?a=1&b=2`

```javascript
function normalize(address) {
  const url = new URL(address);
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (name.startsWith('utm_')) url.searchParams.delete(name);
  }
  url.searchParams.sort();
  return url.href;
}
```

After the function, the four became one. Different addresses with the **same content** still exist: compare the hash of the text.

## Remembering What You Saw

| 2 million addresses | Memory | Error |
|---|---|---|
| Common set (`Set`) | 272 MB | none |
| Bloom filter, 10 bits each | **2.4 MB** | 0.82% |

The error of the Bloom filter is only in one direction: it can say "I already saw it" about a new page, and never forgets one that it saw. Losing 0.8% of the pages is usually acceptable. If it is not, use a table with a unique key.

## The Traps

The internet has pages without an end, by accident or on purpose:

- **A calendar** with the "next month" link forever.
- **Filters of a store**, which combine into millions of addresses.
- **Files of many GB**, and servers that answer 1 byte per second.
- **Addresses of the internal network.** A link to `http://169.254.169.254/` can deliver the credentials of your cloud. Check the IP **after** resolving the name, and in each redirection.

Put limits on everything: depth, pages per site, size, time and number of redirections.

## Choosing the Order

There will always be more addresses than capacity. Give priority to important pages and to those that change a lot: a news home page every few minutes, a page from 2010 once per month.

Many sites need JavaScript to show the content. Opening a real browser is much slower and more expensive, so do it only when the common HTML comes empty.

## Trade-offs

- **Going slowly per site** respects the others, and requires many sites to use the whole capacity.
- **A Bloom filter** saves memory, and loses some pages.
- **Before writing one**, see if the site offers an API, or if Common Crawl already has the data.

## Interview Questions

- Why use one queue per site?
- In which direction does the Bloom filter make mistakes, and why is it acceptable here?
- How do you avoid downloading the same page with four addresses?
- How can a crawler deliver the credentials of your cloud?

## References

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 9, "Design A Web Crawler"](https://bytebytego.com)
- [Allan Heydon and Marc Najork, "Mercator: A Scalable, Extensible Web Crawler" — World Wide Web 2(4), 1999](https://link.springer.com/article/10.1023/A:1019213109274)
- [Christopher Olston and Marc Najork, "Web Crawling" — Foundations and Trends in Information Retrieval 4(3), 2010](https://www.nowpublishers.com/article/Details/INR-017)
- [IETF, "RFC 9309 — Robots Exclusion Protocol"](https://www.rfc-editor.org/rfc/rfc9309.html)
