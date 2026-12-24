---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"How many different people visited today?" With 1 million visitors, the answer can occupy 32 MB or 14 kB, depending on the type that you choose. This lesson compares four types that answer questions about groups: set, sorted set, bitmap and HyperLogLog.

## Use Cases

- Know who liked something, without repetition.
- Make a ranking that updates at each play.
- Count unique visitors with little memory.

## Deep Dive

I ran everything with Redis 8.12.

### Set: without repetition

```text
SADD post:9:likes user:7
SISMEMBER post:9:likes user:7
SCARD post:9:likes
SINTER user:7:follows user:8:follows
```

Adding the same one twice does not change anything. `SINTER` gives who is in both groups: here, the people that the two follow. In very large groups, the operations between sets block the server; if you only want the number, `SINTERCARD` accepts a `LIMIT`.

### Sorted set: each one with a score

```text
ZADD ranking 1500 ana 1720 bia
ZINCRBY ranking 50 ana
ZRANGE ranking 0 9 REV WITHSCORES
ZREVRANK ranking ana WITHSCORE
```

The items are always in order. With **1 million** players, finding someone's position took 13 microseconds, and the first ten, 9. In SQL, the position requires counting everyone who is above.

The score can be a **date**, and this opens other uses:

```text
ZADD events 1766534400 event:1
ZRANGE events 1766530000 1766540000 BYSCORE LIMIT 0 100
ZREMRANGEBYSCORE events 0 1766500000
```

These are the events of a period, and the cleaning of the old ones. The delayed queues and the limit of requests work like this.

### Bitmap: yes or no by number

```text
SETBIT active:2026-12-24 7 1
BITCOUNT active:2026-12-24
```

It uses one bit per user, in the position of the id. It is very small, but only if the ids are small and sequential: a single user with id 4 billion makes Redis reserve **512 MB**. With UUID, it does not work.

### HyperLogLog: only the approximate number

```text
PFADD visits:2026-12-24 user:7
PFCOUNT visits:2026-12-24
PFMERGE visits:week visits:2026-12-23 visits:2026-12-24
```

### The same count, four sizes

I put 1 million different users in each:

| | Memory | Answer | Says who? |
|---|---|---|---|
| Set | 32 MB | 1,000,000 | yes |
| Sorted set | 23 MB | 1,000,000 | yes, with a score |
| Bitmap | 128 kB | 1,000,000 | yes, only with numeric ids |
| HyperLogLog | **14 kB** | 1,005,024 | no |

The error of HyperLogLog was 0.5% (the documentation gives a standard error of 0.81%), and the size does not grow any more, even with billions.

## Trade-offs

- **For a small site, use a set.** The savings only matter with many users or many days.
- **Do not use HyperLogLog to charge someone.** It is an estimate.
- **In a tie, the sorted set orders by name.** If the first to arrive should win, include the time in the score.

## Documentation Links

- [Maxwell Dayvson Da Silva and Hugo Lopes Tavares, "Redis Essentials" (Packt Publishing, 2015) — Chapter 2, "Advanced Data Types (Earning a Black Belt)," p. 27-53](https://www.packtpub.com/product/redis-essentials/9781784392451) — doc
- [Josiah L. Carlson, "Redis in Action" (Manning Publications, 2013) — Chapter 3, "Commands in Redis," sections 3.3 Sets and 3.5 Sorted sets, p. 46-54](https://www.manning.com/books/redis-in-action) — doc
- [Redis Documentation — Sets](https://redis.io/docs/latest/develop/data-types/sets/) — doc
- [Redis Documentation — Sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/) — doc
- [Redis Documentation — Bitmaps](https://redis.io/docs/latest/develop/data-types/bitmaps/) — doc
- [Redis Documentation — HyperLogLog](https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/) — doc
- [Redis Documentation — SINTERCARD](https://redis.io/docs/latest/commands/sintercard/) — doc
- [Redis Documentation — Bloom filter](https://redis.io/docs/latest/develop/data-types/probabilistic/bloom-filter/) — doc
- [Redis Documentation — Cuckoo filter](https://redis.io/docs/latest/develop/data-types/probabilistic/cuckoo-filter/) — doc
- [Redis Open Source 8.0 release notes](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/redisos-8.0-release-notes/) — doc
