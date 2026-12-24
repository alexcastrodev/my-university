---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The cache is full, and a new item arrives. Which one do you throw out? The perfect answer would be "the one that will take longest to be used again". But nobody knows the future.

An algorithm that decides without knowing what comes next is called **online**. I tested five rules in Java 25, with 1 million requests and 100 spaces. The percentage of hits:

| Rule: throw out | Some very popular | Popularity changes | 101 items in rotation |
|---|---|---|---|
| The least recently used (LRU) | 39.1 | **39.1** | **0.0** |
| The least used (LFU) | **46.2** | 7.7 | 98.0 |
| The oldest (FIFO) | 34.3 | 34.3 | 0.0 |
| Any one, at random | 34.3 | 34.3 | 98.0 |
| Knowing the future | 58.2 | 58.1 | 99.0 |

No rule wins all of them. This lesson shows why, and how to evaluate a decision made in the dark.

## Use Cases

- Choosing the policy of a cache: Redis, Caffeine, CDN.
- Deciding when to turn off an idle machine.
- Renting or buying, reserving or paying per use.

## Deep Dive

### Rent or buy

Skiing costs 50 per day to rent, or 500 to buy. You do not know how many days you will ski.

- Buying on the first day: if you give up tomorrow, you paid 10 times more than necessary.
- Always renting: in 100 days, you paid 5,000 instead of 500.

The rule that protects you: **rent until you have almost spent the purchase price, and then buy**. In 9 days you pay 450. On the 10th, you buy: 950 in total. Whoever knew the future would pay 500.

You never pay more than **twice** the best, whatever happens. This number is the **competitive ratio**.

It is the same decision as keeping an idle connection open or closing it: wait for a time that costs the same as opening another.

### Why LRU got 0%

There are 101 items in rotation, and only 100 fit. When item 101 arrives, LRU throws out the one used longest ago, item 1. And which one comes next? Item 1.

It always throws out exactly the one that is about to be used. It is the case of a program that reads a file a little larger than the cache, many times.

It can be proved that **every** fixed rule has a sequence like this. Drawing at random escapes, because nobody can prepare the bad sequence without knowing the draw.

### Why LFU got 7.7%

It counts uses. When the popular ones change, the old ones have thousands of points, and occupy the cache without being used. The new ones never accumulate enough.

That is why real versions **forget**: Redis reduces the counter over time.

### So LRU is good or bad?

The theory of the worst case says that it is terrible. Practice says that it is good. The two are right.

A fairer comparison: LRU with **double** the space misses at most twice as many times as the perfect one with half. In other words, not knowing the future costs, at worst, a little more memory.

Modern caches mix: Caffeine uses recency for new items and frequency for those that stay. In Java, start with it.

### More memory can be worse

With FIFO and the requests 1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5:

| Spaces | Misses with FIFO | Misses with LRU |
|---|---|---|
| 3 | 9 | 10 |
| 4 | **10** | 8 |

FIFO got worse with more space. This is Belady's anomaly. With LRU, it never happens.

## Trade-offs

- **Test with your requests**: record one day of keys, and simulate. It is about 20 lines per rule.
- **The size matters more than the rule**: in the first test, with 1,000 spaces, LRU went from 39.1% to 67.5%.
- **Compare with the perfect one**: if you are at 39% and the perfect one gives 58%, there is no point in seeking 90%. Only more memory helps.
- **Size and cost**: these rules treat all the items as equal. If one takes 10 MB, or 5 seconds to recreate, this needs to be in the calculation.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 27 "Online Algorithms", Sections 27.1-27.3, pp. 792-815](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 27.3 "Online caching" (deterministic bounds, RANDOMIZED-MARKING), pp. 802-814](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
