---
version: 1.1
updatedAt: 2026-12-24
title: "Back-of-the-Envelope Capacity Estimation"
description: "At 50% use, a request takes twice its time. At 95%, 20 times. Four short calculations that decide a design, what one machine handles, and why never plan for 100%."
difficulty: Intermediate
readingTime: 5
tags:
  - System Design
  - Performance
  - Scalability
  - Distributed Systems
  - Estimation
prerequisites:
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
  - label: "Horizontal vs. Vertical Scaling"
    slug: horizontal-vs-vertical-scaling
related:
  - label: "Designing a URL Shortener"
    slug: url-shortener
  - label: "Scalability and Maintainability: Load Parameters and the Operability-Simplicity-Evolvability Triad"
    slug: scalability-and-maintainability-principles
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Designing a Distributed Key-Value Store"
    slug: key-value-store-design
---

## Overview

"We will have 1 million requests per day!" It sounds like a lot. It is **12 per second**, and a small server handles it.

Two minutes of calculation avoid months of the wrong architecture. The aim is not to be exact. It is to know whether the answer is 10, 10 thousand or 10 million. This lesson has four calculations and one trap.

## Calculation 1: Per Second

One day has 86,400 seconds. Round to 100 thousand:

| Per day | Per second, on average |
|---|---|
| 1 million | 12 |
| 100 million | 1,200 |
| 1 billion | 12,000 |

Nobody uses the system evenly. Multiply by **3** for the peak of a common day, and think separately about sales and events.

## Calculation 2: Storage

`quantity per day x size x days x copies`

100 million rows of 100 bytes per day is 10 GB per day, 3.65 TB per year. With 3 copies, 11 TB. Add the indexes, which can double it.

Useful to remember: 1 million x 1 KB = 1 GB. 1 billion x 1 KB = 1 TB.

## Calculation 3: Network

`requests per second x size of the answer`

1,000 per second x 200 KB = 200 MB per second, or **1.6 gigabits**. It already does not fit in a 1 gigabit network card. Images and videos almost always lead to a [CDN](caching-strategies-and-cdns); JSON almost never.

Attention to the unit: networks are sold in **bits**, and files are measured in **bytes**. It is a factor of 8.

## Calculation 4: How Many at the Same Time

It is **Little's law**: `at the same time = per second x duration`.

200 requests per second, each using the database for 50 ms: `200 x 0.05 = 10` busy connections. If the query slows to 500 ms, it becomes 100, and the pool ends. The traffic did not change.

## The Trap: 100% Use

If a server handles 1,000 per second, does it work with 950? I simulated a queue with 2 million requests that arrive at random:

| Use | Average time | The 1% slowest |
|---|---|---|
| 50% | 2 times the service | 9 times |
| 80% | 5 times | 23 times |
| 90% | 10 times | 46 times |
| 95% | **20 times** | **95 times** |

A request that takes 10 ms alone takes 200 ms on average with 95% of use. The requests do not arrive evenly, and there is no slack for the queue to empty.

The average follows `1 / (1 - use)`. Plan for **60 to 70%** at the peak, and remember that, if one of three servers falls, the other two receive 50% more.

The model has one server and random arrivals. With several servers sharing one queue, the curve rises later, and rises in the same way.

## What One Machine Handles

Measured in the other lessons of this track, all in containers on a laptop:

| | Per second |
|---|---|
| PostgreSQL, changing the same row | 5 thousand |
| PostgreSQL, inserting rows | 23 thousand |
| Redis | 198 thousand |
| Memcached | 542 thousand |
| Kafka, in large batches | 1 million |

Do not copy these numbers to your project: they show the **order of magnitude**. Measure with your data.

And the usual latencies: memory, 100 nanoseconds. SSD, about 100 microseconds. Another machine in the same datacenter, 0.5 ms. Another continent, 150 ms. Between the first and the last there is a factor of 1.5 million.

## A Complete Example

A photo application, 10 million people per day, each one sees 50 photos and 1 in 10 sends one:

```mermaid
flowchart LR
    U["10 million people"] --> V["500 million views per day: 6 thousand/s, peak 18 thousand/s"]
    U --> E["1 million uploads per day: 12/s"]
    V --> N["x 200 KB = 3.6 GB/s: CDN"]
    E --> D["x 2 MB = 2 TB per day: object storage"]
```

The conclusion came by itself: the uploads are trivial, the views need a CDN, and the photos do not go into the database. The rest of the design discusses details.

## Trade-offs

- **Rounding a lot** lets you calculate in your head, and does not serve for buying machines.
- **Wrong assumptions** weigh more than wrong calculations. Say them aloud, for somebody to correct.
- **Planning 100 times larger** costs money and complexity today. Plan for 10 times, and know what will be the next limit.

## Interview Questions

- How many requests per second are 100 million per day?
- Why does a server at 95% use answer 20 times slower?
- The query went from 50 to 500 ms. What happens to the connections?
- In the photo example, which number decides the architecture?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 2, "Back-of-the-Envelope Estimation"](https://bytebytego.com)
- [Colin Scott — "Latency Numbers Every Programmer Should Know" (interactive visualization, based on Peter Norvig's and Jeff Dean's figures)](https://colin-scott.github.io/personal_website/research/interactive_latency.html)
- [Jonas Bonér et al. — "Latency Numbers Every Programmer Should Know" (GitHub Gist)](https://gist.github.com/jboner/2841832)
- [Google SRE Book — Chapter 4: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)
