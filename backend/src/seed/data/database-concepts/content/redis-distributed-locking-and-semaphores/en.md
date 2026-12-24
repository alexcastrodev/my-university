---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Three servers have the same scheduled task, and only one should run it. A lock in Redis solves this with one command. But the lock has a deadline, and a slow program can continue to work after losing it. This lesson shows the correct lock, the most common error, and what to do when an error costs money.

## Use Cases

- Run a scheduled task on only one of the servers.
- Avoid two programs calculating the same heavy result.
- Limit how many use a resource at the same time.

## Deep Dive

I ran everything with Redis 8.12.

### Take and release

```text
SET lock:report 7f3a... NX PX 30000
DELEX lock:report IFEQ 7f3a...
```

- `NX`: only takes if nobody has it.
- `PX 30000`: if the program dies, it is released by itself in 30 seconds.
- `7f3a...`: a **random** value, different for each attempt. It says who the owner is.
- `DELEX ... IFEQ` (version 8.4): only deletes if it is still yours.

In older versions, the last one is a script. It has the same effect:

```lua
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
```

### The most common error

Releasing with a simple `DEL`. I made A take longer than the deadline:

1. A took the lock. The deadline ended.
2. B took the lock, correctly.
3. A finished, and did `DEL`. **It deleted B's lock.**
4. C took the lock, with B still working.

Two at the same time, and no error. With `IFEQ`, step 3 answers 0 and deletes nothing.

### The deadline can end in the middle of the work

Even with everything right, A may freeze (a pause of the garbage collector, a slow network) and wake up without knowing that it lost the lock:

```mermaid
sequenceDiagram
    participant A
    participant R as Redis
    participant B
    participant S as Database

    A->>R: SET lock A NX PX 10000
    Note over A: freezes
    R->>R: the deadline ends
    B->>R: SET lock B NX PX 10000
    B->>S: writes
    A->>S: wakes up and writes on top
    Note over S: which one is right?
```

No lock with a deadline prevents this, in Redis or in any other. Who can prevent it is **the one who receives the write**. Use a number that only increases, and refuse the old one:

```sql
update report
set total = 900, fence = 34
where id = 1 and fence < 34;
```

If the update changes 0 rows, someone more recent has already written. The number comes from an `INCR lock:report:fence`, after taking the lock.

### Two types of lock

| If two run together... | Then |
|---|---|
| you only spend work twice | Redis is enough |
| money, stock or data get wrong | lock in the database itself |

In the second case, if the data is in PostgreSQL, use `select ... for update`, a `unique`, or `pg_advisory_xact_lock`: the lock and the data are in the same place, and end together.

A Redis with a replica also does not solve it: the replication is asynchronous. If the primary falls right after granting the lock, the replica can grant the same one to another. The Redlock algorithm uses 5 independent servers for this, but the freezing in the middle continues to exist.

### At most N at the same time

Use a sorted set with the deadline of each one:

```lua
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[4])
return 1
```

The arguments are: now, the end of the deadline, the maximum, and the random value. First it removes the expired ones, then it counts. To release, `ZREM`.

## Trade-offs

- **Use a ready library:** Redisson in Java, `redis-py` in Python. They have ways to renew the deadline while you work.
- **Choose the deadline by the slowest case,** not by the average.
- **Sometimes the best lock is none.** An operation that can repeat without harm does not need it.

## Documentation Links

- Josiah Carlson, "Redis in Action" (Manning, 2013) — Chapter 6, "Application components in Redis," sections 6.2 "Distributed locking" and 6.3 "Counting semaphores," p. 116-133 — doc
- [Redis Documentation — Distributed Locks with Redis (Redlock algorithm, safety and liveness guarantees, analysis)](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/) — doc
- [Redis Documentation — SET command (NX, EX/PX options)](https://redis.io/docs/latest/commands/set/) — doc
- [Redis Documentation — EXPIRE command](https://redis.io/docs/latest/commands/expire/) — doc
- [Martin Kleppmann — "How to do distributed locking" (Redlock safety critique)](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) — doc
- [antirez — "Is Redlock safe?" (response to the Kleppmann critique)](https://antirez.com/news/101) — doc
- [redis-py Documentation — Lock (built-in distributed lock context manager)](https://redis.readthedocs.io/en/stable/lock.html) — doc
