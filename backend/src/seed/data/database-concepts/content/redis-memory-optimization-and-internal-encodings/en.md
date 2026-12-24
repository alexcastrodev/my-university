---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The same data can occupy 59 MB or 14 MB in Redis. The difference is in an internal compact format, used while the group is small. This lesson shows where the limit is, a technique that saves four times, and what to do before it.

## Use Cases

- Reduce the memory bill.
- Discover which keys occupy the most.
- Avoid the server running out of memory.

## Deep Dive

I ran everything with Redis 8.12.

### First, discover who occupies

```bash
redis-cli --memkeys
redis-cli INFO memory
redis-cli MEMORY USAGE user:7
redis-cli OBJECT ENCODING user:7
```

Almost always the largest savings are here: keys without a deadline, that nobody reads any more. Correct this before changing any format.

### The compact format

A small hash is kept as a list in a row (`listpack`), without internal pointers. When it grows, it becomes a real table:

| Hash | Format | Memory |
|---|---|---|
| 512 fields | `listpack` | 5.8 kB |
| 513 fields | `hashtable` | **22.9 kB** |

**One more field, and four times more memory.** The same happens if a single value goes over 64 bytes. Removing fields does not bring it back to the compact format.

| Type | Limit of items | Limit of the value |
|---|---|---|
| Hash | 512 | 64 bytes |
| Set | 128 (512 if all are integers) | 64 bytes |
| Sorted set | 128 | 64 bytes |

Old books cite other numbers. See yours with `CONFIG GET '*max-listpack*'`.

### Group small keys

Each key has a fixed cost, besides the value. With 1 million short names:

```text
SET user:123456:name ana
HSET user:1234 56 ana
```

| | Memory |
|---|---|
| One key for each | 59 MB |
| Hashes with 100 fields each | **14 MB** |

The number is divided in two: the beginning is the key, and the last two digits are the field. Each hash stays below the limit.

You lose something: the reading gets less clear, and the deadline is per field (`HEXPIRE`), and not per key. It is worth it with **millions** of small values.

### Set a ceiling

```ini
maxmemory 2gb
maxmemory-policy allkeys-lru
```

By default there is no limit, and Redis grows until the system kills it. When reaching the ceiling:

| Policy | What it does | For |
|---|---|---|
| `noeviction` (default) | refuses writes | data that cannot be lost |
| `allkeys-lru` | deletes the least recently used | cache |
| `volatile-ttl` | deletes the ones that expire first | cache and data mixed |

Leave room on the machine: when saving to disk, Redis can need more memory for a while.

## Trade-offs

- **Increasing the limits of the compact format saves memory and spends CPU:** in it, Redis searches from item to item.
- **Shortening names helps little** and makes everything more difficult to understand. Start with the deadlines.
- **Measure with your data,** using `MEMORY USAGE`, before changing the code.

## Documentation Links

- [Josiah L. Carlson, "Redis in Action" (Manning Publications, 2013) — Chapter 9, "Reducing memory use," Sections 9.1–9.3, p. 209-226](https://www.manning.com/books/redis-in-action) — doc
- [Redis Documentation — Memory optimization (special encodings, hash-based plain key-value store pattern)](https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/) — doc
- [Redis Documentation — OBJECT ENCODING](https://redis.io/docs/latest/commands/object-encoding/) — doc
- [Redis Documentation — GETRANGE / SETRANGE](https://redis.io/docs/latest/commands/getrange/) — doc
- [Redis Documentation — GETBIT / SETBIT](https://redis.io/docs/latest/commands/setbit/) — doc
- [Redis Documentation — HyperLogLog](https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/) — doc
- [Redis Documentation — Sets (set-max-listpack-entries, Redis 7.2)](https://redis.io/docs/latest/develop/data-types/sets/) — doc
