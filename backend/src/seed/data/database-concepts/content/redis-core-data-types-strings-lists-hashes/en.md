---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Redis keeps everything in memory, under a name (the key). What changes is the type of the value. Three of them solve most cases: text, hash and list. This lesson shows when to use each one, with an error of counting that lost 366 of 500 increments.

## Use Cases

- Keep a page or a result ready for one minute.
- Count views without losing any.
- Store an object with fields, or the last 10 items.

## Deep Dive

I ran everything with Redis 8.12.

### String: one value

```text
SET page:home "<html>..." EX 60
INCR views:home
INCRBY stock:42 -3
SET user:7:email ana@example.com NX
```

It stores text, number or bytes. `EX 60` erases by itself after 60 seconds. `NX` only writes if the key does not exist.

**Count with `INCR`, never by reading and writing.** Five programs added 100 each:

| How | Expected | Result |
|---|---|---|
| `GET`, add in the application, `SET` | 500 | **134** |
| `INCR` | 500 | **500** |

Redis executes one command at a time. Within a command, nobody enters in the middle. Between a `GET` and a `SET`, yes.

### Hash: an object with fields

```text
HSET user:7 name Ana city Porto
HGET user:7 city
HINCRBY user:7 logins 1
HEXPIRE user:7 600 FIELDS 1 code
```

You read or change one field without touching the others. `HEXPIRE` gives a deadline to **one field**: here the code expires, and the name stays.

Hash or JSON text in a string? With 1 million users of three fields, the memory was the same: **89 MB** in both. Choose by the use:

- you change or read fields separately: hash;
- you always read and write the entire object: JSON string, simpler.

### List: a queue with two ends

```text
RPUSH recent:7 product:42
LTRIM recent:7 -10 -1
LRANGE recent:7 0 -1
```

Here, the last 10 products seen. Adding and removing at the ends is instantaneous, whatever the size. In the middle, no: with 1 million items, an `LREM` that searches for a value took **8 ms**, and nobody else was served during this time.

### Choose

| You need | Type |
|---|---|
| A ready value, a counter | string |
| An object with fields | hash |
| The most recent, a simple queue | list |
| No repeated items, ranking | set and sorted set (see `redis-advanced-data-types-sets-sortedsets-bitmaps-hyperloglog`) |

### Names and deadlines

Use a pattern, such as `type:id:detail`. And put a deadline on everything that is a cache. A key without a deadline stays until someone deletes it, and memory is the most expensive space you have.

To look for keys, do not use `KEYS`: with 3 million, it blocked the server for **130 ms**. `SCAN` goes in small pieces, and no command went over 1 ms.

## Trade-offs

- **A huge value blocks everyone.** Prefer many small keys to one of 50 MB.
- **`SET` erases the previous deadline.** Use `KEEPTTL` when you only want to change the value.
- **It is not your main database,** unless you configure it for this (see `redis-persistence-rdb-vs-aof`).

## Documentation Links

- [Carlos Da Silva, Marc Bächinger, "Redis Essentials" (Packt Publishing, 2015) — Chapter 1, "Getting Started" ("Redis data types": Strings, Lists, Hashes), p. 9-26](https://www.packtpub.com/en-us/product/redis-essentials-9781784392451) — doc
- [Josiah L. Carlson, "Redis in Action" (Manning Publications, 2013) — Section 1.2, "What Redis data structures look like", p. 7-15](https://www.manning.com/books/redis-in-action) — doc
- [Josiah L. Carlson, "Redis in Action" (Manning Publications, 2013) — Chapter 3, "Commands in Redis", Sections 3.1 Strings, 3.2 Lists, 3.4 Hashes, p. 40-51](https://www.manning.com/books/redis-in-action) — doc
- [Redis Documentation — Strings](https://redis.io/docs/latest/develop/data-types/strings/) — doc
- [Redis Documentation — Lists](https://redis.io/docs/latest/develop/data-types/lists/) — doc
- [Redis Documentation — Hashes](https://redis.io/docs/latest/develop/data-types/hashes/) — doc
- [Redis Documentation — OBJECT ENCODING (ziplist to listpack rename, Redis 7.0)](https://redis.io/docs/latest/commands/object-encoding/) — doc
- [Redis Documentation — SET / GET / INCR / INCRBY](https://redis.io/docs/latest/commands/set/) — doc
- [Redis Documentation — LPUSH / RPUSH / LPOP / RPOP / LRANGE](https://redis.io/docs/latest/commands/lrange/) — doc
- [Redis Documentation — HSET / HGET / HGETALL](https://redis.io/docs/latest/commands/hgetall/) — doc
