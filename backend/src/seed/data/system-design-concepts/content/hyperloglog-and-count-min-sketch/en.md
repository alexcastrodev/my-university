---
version: 1.0
updatedAt: 2026-12-23
title: "HyperLogLog and Count-Min Sketch"
description: "Counting one million different items in 16 KB instead of 80 MB, and finding the most frequent ones without a counter for each. How the two structures work, the error measured in each, and when an exact count is better."
difficulty: Advanced
readingTime: 8
tags:
  - Data Structures
  - Analytics
  - Streaming
  - Probabilistic
prerequisites: []
related:
  - label: "Redis vs. Memcached: Choosing an In-Memory Cache"
    slug: redis-vs-memcached
  - label: "Stream Processing: Time and Windows"
    slug: stream-processing-time-and-windows
  - label: "Designing Ad Click Event Aggregation"
    slug: ad-click-event-aggregation
  - label: "Rate Limiting"
    slug: rate-limiting
---

## Overview

How many different visitors did the site have today? Which are the 10 most requested products of the last hour? An exact answer requires keeping every item. **Sketches** answer with a small and known error, using a fixed amount of memory that does not grow with the traffic. The two most used are **HyperLogLog**, to count different items, and **Count-Min Sketch**, to count how many times each item appeared.

They are of the same family as the Bloom filter, which answers "have I seen this one?".

## HyperLogLog: How Many Different Ones

### The idea

Flip a coin until heads comes up. If someone says that their longest sequence of tails was 10, they probably played about a thousand times. HyperLogLog does this with the hash of each item: it counts the zeros at the beginning, and keeps only the **largest** count seen.

A single value would vary a lot. So the first bits of the hash choose one of 16,384 registers, and the final result is an average (harmonic) of all of them. A repeated item has the same hash and does not change anything, which is exactly what we want.

### Measured

An implementation of about 10 lines in Python, with 16,384 registers of 1 byte:

| Different items | Estimate | Error |
|---|---|---|
| 1,000 | 997 | 0.3% |
| 100,000 | 99,534 | 0.5% |
| 1,000,000 | 981,115 | 1.9% |

It always uses 16 KB. A `set` with the same million texts used 80 MB.

The paper by Flajolet and colleagues gives the typical error: `1.04 / √registers`, here 0.81%. It is a standard deviation, not a limit: in 20 repetitions with other hashes, the worst had an error of 1.2%, and the 1.9% above was an unlucky case.

### The property that matters: union

Two HyperLogLogs are joined by taking the larger value of each register. The result is **identical** to the one of a single structure that had seen everything.

One server saw items 0 to 599,999, and another 400,000 to 999,999:

| Operation | Result | Correct |
|---|---|---|
| add the two counts | 1,181,969 | no: it counts the common ones twice |
| join the structures | 981,115 | the same estimate as one server that saw everything |

This allows keeping one per hour and answering per day, week or month, or one per server and joining at the end. With exact numbers per hour, this is impossible.

In Redis: `PFADD visits:2026-12-23 user:42`, `PFCOUNT`, `PFMERGE`. It uses 12 KB per key.

## Count-Min Sketch: How Many Times Each One

### The idea

A table with 5 rows and `w` columns of counters. Each item adds 1 in one column of each row, chosen by 5 different hashes. To read, take the **smallest** of the 5 values: collisions only add, so the smallest is the least contaminated.

```python
def add(item):
    for row in range(depth):
        table[row][hash(row, item) % width] += 1

def estimate(item):
    return min(table[row][hash(row, item) % width] for row in range(depth))
```

### Measured

One million events over 200 thousand possible items, with a few very popular ones:

| Item | Real | 40 KB | 400 KB |
|---|---|---|---|
| the most frequent | 77,822 | 77,976 | 77,827 |
| the 10th | 7,916 | 8,101 | 7,918 |
| the 100th | 770 | 881 | 771 |
| a rare one | 12 | **82** | 14 |

No estimate was below the real value, for any item: **it never underestimates**. The error is on average the same for all (166 with 40 KB), so it is irrelevant for the popular ones and terrible for the rare ones. It serves to find who is at the top, not to know the count of anyone.

The guarantee of the paper: the error is at most `e × events / width`, with a probability of at least `1 - e^-depth`. With 2,000 columns, 1,359. With 20,000, 136.

### Uses

- Who are the clients that send the most requests, in order to limit them.
- Which cache keys are too hot.
- The most frequent items: a sketch plus a small list with the current top.

## Which One to Use

| Question | Structure | Typical error |
|---|---|---|
| have I seen this item? | Bloom filter | says yes without having seen |
| how many different ones? | HyperLogLog | about 1%, up or down |
| how many times this one? | Count-Min Sketch | always up |
| what is the p99? | t-digest or DDSketch | small at the extremes |

## Before Using One

With 100 thousand items, use `COUNT(DISTINCT ...)` or a `HashSet`. A sketch is worth it when the exact set does not fit in memory, when there are **many** counters (one per page, per client, per hour), or when it is necessary to join partial results.

Do not use a sketch for billing, for stock, or for a limit that somebody will dispute. In these cases the error has an owner.

## Trade-offs

- **They do not list the items.** You learn how many there are, but not which ones.
- **They do not remove.** There is no way to take an item out of a HyperLogLog. Use one per period and discard the old ones.
- **Intersection is imprecise.** Calculating it by subtraction joins the errors of three estimates, and can be wrong by much more than 1%.
- **An attacker can choose the items.** With a known hash, it is possible to inflate a count. Use a hash with a secret key if the input comes from outside.

## Interview Questions

- You keep the number of different visitors per hour. Why is it not possible to add 24 values and obtain the number for the day? How do you solve it?
- Why does the Count-Min Sketch use the minimum and not the average?
- How would you find the 100 most played songs of the last hour without a counter per song?
- In which case would you refuse to use a sketch, even with a lot of data?

## References

- [Flajolet, Fusy, Gandouet and Meunier, "HyperLogLog: the analysis of a near-optimal cardinality estimation algorithm", AofA 2007](https://algo.inria.fr/flajolet/Publications/FlFuGaMe07.pdf)
- [Cormode and Muthukrishnan, "An improved data stream summary: the count-min sketch and its applications", Journal of Algorithms](https://doi.org/10.1016/j.jalgor.2003.12.001)
- [Redis: Probabilistic data types](https://redis.io/docs/latest/develop/data-types/probabilistic/)
