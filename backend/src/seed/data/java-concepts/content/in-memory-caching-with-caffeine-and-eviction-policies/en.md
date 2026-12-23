---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A `ConcurrentHashMap` used as a cache works on the first day. It has no limit, so it grows until the memory runs out. When you set a limit, a question appears: with the cache full, **who leaves?**

The usual answer is LRU: whoever has gone the longest without being used. It is simple, it is in every course, and it loses to newer ideas that cost the same.

This concept compares three policies with the same accesses, and shows **Caffeine**, the library that Spring Boot uses for local cache, with the details that matter in production.

## Use Cases

- **Data that is read a lot and changes little**: products, permissions, configuration, exchange rates.
- **Expensive calculations** with inputs that repeat.
- **In front of Redis**, to save the network trip for the most requested keys.
- **Replacing a `static Map`** that nobody ever empties.

## Deep Dive

### A few keys receive almost everything

In most systems, accesses are concentrated. I simulated 1 million reads over 100,000 products, with some much more popular than others (a Zipf distribution, exponent 0.9):

| Cache holds | Hit rate |
|---|---|
| 1% of the products | 44.5% |
| 5% | 59.5% |
| 10% | 66.2% |
| 20% | 74.2% |
| 50% | 85.1% |

The first 1% is worth 44 points. Going from 20% to 50% costs 30 times that, and gives 11. A small cache solves most of it, and doubling it helps less each time.

### Who leaves when it is full

The same reads, always with room for 1,000 items:

| Accesses | LRU | SIEVE | Caffeine |
|---|---|---|---|
| popular products | 34.2% | 44.8% | 44.0% |
| the same, plus a job that reads everything from time to time | 28.4% | 37.3% | 35.5% |
| a loop over 1,200 items | **0%** | **0%** | **72.1%** |

LRU gives a place to anyone who arrives. A product requested only once takes out one that is requested every minute, and leaves later without ever having been useful. And in the loop of 1,200 with room for 1,000, it always throws away exactly what will be needed next: zero hits.

**TinyLFU**, the idea behind Caffeine, asks before letting in: "are you more frequent than the one that would leave?". It keeps an approximate count of each key, in very little memory, in the style of a Bloom filter. The counts are halved from time to time, so that yesterday's success does not stay forever.

**SIEVE**, from 2024, is even simpler than LRU: a queue, one "was visited" bit per item, and a hand that walks along it removing whoever was not visited. A hit only marks the bit, without moving anything, so it needs no lock. In the paper, over 1,559 real traces, it had the lowest miss rate in more than 45% of them. My loop shows that no policy wins everywhere.

You do not need to implement any of them. You need to know that the policy matters, and to measure with your own accesses.

### Using Caffeine

The dependency is `com.github.ben-manes.caffeine:caffeine`:

```java
LoadingCache<Integer, Product> products = Caffeine.newBuilder()
        .maximumSize(10_000)
        .refreshAfterWrite(Duration.ofMinutes(1))
        .expireAfterWrite(Duration.ofMinutes(10))
        .recordStats()
        .build(repository::find);

Product p = products.get(42);
```

There are two times, and they do different things:

- **`expireAfterWrite`**: after 10 minutes, the value is not valid anymore. Whoever asks waits for the load.
- **`refreshAfterWrite`**: after 1 minute, the first one to ask starts a reload in the background, and nobody waits. In the meantime, the old value is served.

With 200 readers at the same time on a value past the refresh time, and a 200 ms query, there was 1 query, and the slowest reader waited 4 ms.

The pair also protects against a database that goes down. With it out, the refresh failed, Caffeine logged a warning, and `get` **kept returning the old value**. The error only reached the caller after `expireAfterWrite`. So the distance between the two times is how long you tolerate a database outage.

### Load inside the cache

```java
Integer v = cache.getIfPresent(key);          // 200 loads
if (v == null) { v = load(key); cache.put(key, v); }

Integer w = cache.get(key, this::load);       // 1 load
```

200 threads asked for the same absent key. In the first form, all of them saw that it was missing, and all of them went to the database. In the second, one loads and the others wait. This problem is called **cache stampede**, and with Redis it has other details: see `spring-cache-abstraction-and-redis`.

The function runs while holding a lock on that part of the table, so do not touch the same cache inside it.

### When the items have different sizes

`maximumSize` counts items. A thousand names and a thousand PDFs are the same to it, and not to your memory:

```java
Cache<String, byte[]> files = Caffeine.newBuilder()
        .maximumWeight(10 << 20)                                  // 10 MB
        .weigher((String name, byte[] content) -> content.length)
        .build();
```

I put in 50 files of 1 MB, and 10 stayed.

### Two surprises

**The object is the same one, not a copy.** Whoever changes what they received changes it for everyone:

```java
Cache<Integer, List<String>> tags = Caffeine.newBuilder().maximumSize(10).build();
tags.get(1, k -> new ArrayList<>(List.of("a"))).add("b");
tags.getIfPresent(1);   // [a, b]
```

Keep immutable things: a `record`, `List.copyOf`.

**`null` is not kept.** If the function returns `null`, the next call queries again. Someone asking for ids that do not exist goes through the cache every time. Keep an `Optional`, with a shorter time.

## Trade-offs

- **Each instance has its own copy.** With 5 instances, a change appears in each one at a different moment, and deleting in one does not delete in the others. If everyone needs to see the same thing, use a shared cache, or a very short time.
- **It competes for the heap.** Objects that live long make the work of the garbage collector heavier. Start with a small one, and look at the table at the beginning.
- **A cache with no metrics is a guess.** `recordStats()` gives the hit rate. A cache with 5% of hits is memory spent, and one more place for old data.
- **The policy matters less than the key.** If the key includes the time or the request id, nothing will ever hit.
- **Restarting empties everything.** Right after a deploy, the database receives all the load. Know whether it can take it.
- **Not everything needs a cache.** If the query takes 1 ms with the right index, the cache only adds the chance of showing something old.

## Documentation Links

- [Einziger, Friedman and Manes, "TinyLFU: A Highly Efficient Cache Admission Policy"](https://arxiv.org/abs/1512.00727) - doc
- [Zhang et al., "SIEVE is Simpler than LRU" (NSDI 2024)](https://www.usenix.org/conference/nsdi24/presentation/zhang-yazhuo) - doc
- [Caffeine: Refresh](https://github.com/ben-manes/caffeine/wiki/Refresh) - doc
