---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Since version 8, Redis comes with JSON, search, vectors, time series and Bloom filters, without installing anything. This lesson runs an example of each one, and helps to decide when they replace another database, and when they do not.

## Use Cases

- Search products by text, price and category.
- Find similar items with vectors.
- Discard with 1.4 MB what surely does not exist among 1 million.

## Deep Dive

I ran everything with Redis 8.12, with the official image and no module.

### JSON and search

```text
JSON.SET product:1 $ '{"name":"Mechanical keyboard","price":90,"tags":["usb"]}'
JSON.NUMINCRBY product:1 $.price 5
FT.CREATE products ON JSON PREFIX 1 product: SCHEMA
  $.name AS name TEXT $.price AS price NUMERIC $.tags[*] AS tags TAG
FT.SEARCH products 'keyboard'
FT.SEARCH products '@price:[0 50] @tags:{usb}'
```

The index updates by itself at each `JSON.SET` with a key that begins with `product:`. The first search finds by the word, and the second combines a range of price with a label.

**Typing errors do not find anything by default:** `keybord` returned 0. With `%keybord%`, which accepts one letter of difference, it returned 1.

### Vectors

A vector is a list of numbers that represents the meaning of a text or image. Similar meanings stay close:

```text
VADD animals VALUES 3 1 0 0 cat
VADD animals VALUES 3 0.9 0.1 0 feline
VADD animals VALUES 3 0 0 1 car
VSIM animals VALUES 3 1 0 0 COUNT 2 WITHSCORES
```

It answered `cat` (0.99999) and `feline` (0.997), and not `car`. In real life, the numbers come from an AI model, and there are hundreds of them. The search is approximate: it is fast, and can skip a good result.

### Time series

```text
TS.CREATE temp:room1 RETENTION 86400000
TS.ADD temp:room1 * 21.5
TS.ADD temp:room1 * 22.5
TS.RANGE temp:room1 - + AGGREGATION avg 60000
```

It answered 22, the average of the minute. `RETENTION` deletes by itself what is more than one day old.

### Bloom filter: "surely not"

```text
BF.RESERVE emails 0.01 1000000
BF.ADD emails ana@example.com
BF.EXISTS emails bia@example.com
```

It answers "surely does not exist" or "**perhaps** exists". I put 1 million items, and it occupied **1.4 MB**. Of 100,000 that did not exist, it said "perhaps" to 507 (0.5%). Those go to the database to be sure, and the others do not need to.

It never says "no" to something that was added, and it does not allow removing.

### When to use, and when not to

| You need | Redis 8 | Another |
|---|---|---|
| Search in data that is already in Redis | good | |
| Search in data that is in PostgreSQL | | its own search, or `pgvector`, without copying |
| Large search, with many languages | | Elasticsearch or OpenSearch |
| Time series of a few days | good | Prometheus or TimescaleDB for months |

Everything stays **in memory**, including the indexes. It is very fast, and also expensive per GB.

## Trade-offs

- **Two copies of the same data go out of sync.** If the truth is in another database, plan how to rebuild the one in Redis.
- **Valkey does not have this in the base image** (see `redis-licensing-history-and-the-valkey-fork`). Using these commands makes it harder to change.
- **An index makes each write more expensive.** Index only the fields that you search.

## Documentation Links

- [Redis Documentation — JSON](https://redis.io/docs/latest/develop/data-types/json/) — doc
- [Redis Documentation — Redis Query Engine (RediSearch)](https://redis.io/docs/latest/develop/ai/search-and-query/) — doc
- [Redis Documentation — FT.CREATE](https://redis.io/docs/latest/commands/ft.create/) — doc
- [Redis Documentation — FT.SEARCH](https://redis.io/docs/latest/commands/ft.search/) — doc
- [Redis Documentation — Vector sets](https://redis.io/docs/latest/develop/data-types/vector-sets/) — doc
- [Redis Documentation — Time series](https://redis.io/docs/latest/develop/data-types/timeseries/) — doc
- [Redis Documentation — Bloom filter](https://redis.io/docs/latest/develop/data-types/probabilistic/bloom-filter/) — doc
- [Redis Documentation — Cuckoo filter](https://redis.io/docs/latest/develop/data-types/probabilistic/cuckoo-filter/) — doc
- [Redis Documentation — Count-min sketch](https://redis.io/docs/latest/develop/data-types/probabilistic/count-min-sketch/) — doc
- [Redis Documentation — Top-K](https://redis.io/docs/latest/develop/data-types/probabilistic/top-k/) — doc
- [Redis Documentation — t-digest](https://redis.io/docs/latest/develop/data-types/probabilistic/t-digest/) — doc
- [Redis Blog — Redis 8 is now GA, loaded with new features and more than 30 performance improvements](https://redis.io/blog/redis-8-ga/) — doc
- [Redis Blog — Redis is now available under the AGPLv3 open source license](https://redis.io/blog/agplv3/) — doc
- [Redis Open Source 8.0 release notes](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/redisos-8.0-release-notes/) — doc
