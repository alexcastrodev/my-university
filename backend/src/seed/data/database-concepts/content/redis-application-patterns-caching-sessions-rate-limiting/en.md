---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Three uses pay for a Redis: cache, session and limit of requests. All three have a trap that only appears with many users at the same time. In my test, a cache that expired made 30 programs repeat the same heavy calculation. This lesson shows the correct version of each one.

## Use Cases

- Relieve a slow query that everyone makes.
- Keep the login of the users in several servers.
- Limit how many requests each client makes.

## Deep Dive

I ran everything with Redis 8.12.

### Cache: look, calculate, save

```text
GET page:home
SET page:home "..." EX 60
DEL page:home
```

Look in Redis. If it is not there, take it from the database and save it with a deadline. When changing the data, save in the database **first**, and then delete the key. Even so, someone may write the old value in the meantime; the deadline is what limits this error. Never save without one.

### When everyone calculates together

The key expired, and 30 requests arrived at the same instant:

| | Heavy calculations |
|---|---|
| Without protection | **30** |
| With a lock | **1** |

The lock is a `SET page:home:lock 1 NX EX 5`. Whoever takes it calculates; the others wait 100 ms and look again. It is exactly when the site is full that this saves the database.

Two more cares:

- **Vary the deadline:** 60 seconds plus a random number up to 10, so that many keys do not expire together.
- **Save also "does not exist",** for a few seconds. Otherwise, whoever asks for ids that do not exist always reaches the database.

### Session

```text
HSET session:9f2c user 7 cart 3
EXPIRE session:9f2c 1800
```

The id must be long and random. Renew the deadline at each access. To disconnect a user from everywhere, also keep a set `user:7:sessions` with their sessions.

If Redis loses the data, everyone needs to log in again. Turn on the AOF (see `redis-persistence-rdb-vs-aof`), and do not use a memory policy that deletes sessions.

### Limit of requests

The simplest is a counter for each period:

```lua
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
if n > tonumber(ARGV[1]) then return 0 end
return 1
```

The script guarantees the deadline. If you do an `INCR` and an `EXPIRE` separately, and the program dies in the middle, the counter **never** expires, and the client stays blocked forever.

This version has a flaw at the turn of the period. With a limit of 100 every 2 seconds, I sent requests at the end of one and at the beginning of the next. **199 passed in 0.4 second.**

If this matters, keep the time of each request:

```lua
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ARGV[2])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1
```

Of 150 requests, exactly 100 passed, and there is no turn. It costs more memory: one item for each accepted request. `ARGV[3]` is a unique id of the request.

### If Redis falls?

Decide before, for each use:

| Use | Without Redis |
|---|---|
| Cache | go to the database, with a limit so as not to bring it down too |
| Limit of requests | let it pass, or refuse: it depends on what you protect |
| Session | there is no exit: it needs a replica |

And use a short timeout, of about 100 ms. A slow cache is worse than none.

## Trade-offs

- **Measure how much it hits.** Compare `keyspace_hits` with `keyspace_misses` in `INFO stats`. Below half, the cache may only be making things more complex.
- **First correct the query.** A missing index is cheaper than a cache.
- **A cache inside the application** is even faster for data that almost never changes.

## Documentation Links

- [Josiah Carlson, "Redis in Action" (Manning, 2013) — Chapter 2, "Anatomy of a Redis web application," p. 24-36](https://www.manning.com/books/redis-in-action) — doc
- [Josiah Carlson, "Redis in Action" (Manning, 2013) — Chapter 5, "Using Redis for application support," sections 5.1-5.2, p. 90-101](https://www.manning.com/books/redis-in-action) — doc
- [Redis Documentation — EXPIRE (TTL semantics, expire accuracy, replication behavior)](https://redis.io/docs/latest/commands/expire/) — doc
- [Redis Documentation — SETEX (equivalence to SET key value EX seconds)](https://redis.io/docs/latest/commands/setex/) — doc
- [Redis Documentation — SET (EX/PX/NX/XX/GET options)](https://redis.io/docs/latest/commands/set/) — doc
- [Redis Documentation — Sorted sets (ZADD, ZINCRBY, ZREMRANGEBYRANK, ZREMRANGEBYSCORE, ZINTERSTORE)](https://redis.io/docs/latest/develop/data-types/sorted-sets/) — doc
- [Redis Documentation — Redis rate limiter use case (fixed window, sliding window, token bucket)](https://redis.io/docs/latest/develop/use-cases/rate-limiter/) — doc
- [Redis Documentation — Client-side caching reference (RESP3 tracking and invalidation)](https://redis.io/docs/latest/develop/reference/client-side-caching/) — doc
