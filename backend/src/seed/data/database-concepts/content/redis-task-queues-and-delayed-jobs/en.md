---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A list in Redis becomes a queue with two commands. The problem is that the simple version **loses the task** if the program dies in the middle. This lesson shows this loss, the version that recovers, and how to schedule a task for later.

## Use Cases

- Send e-mails outside the user's request.
- Schedule a reminder for tomorrow.
- Decide when to use a ready library.

## Deep Dive

I ran everything with Redis 8.12.

### The simple queue

```text
RPUSH jobs '{"id":1,"type":"email"}'
BLPOP jobs 5
```

Whoever creates puts it on one end, and whoever works takes it from the other. `BLPOP` waits up to 5 seconds for a task, without asking all the time.

The flaw: I put 3 tasks, took one, and "killed" the program. There were 2 left. The first **no longer existed anywhere**.

### The queue that recovers

Move, in place of removing:

```text
BLMOVE jobs jobs:working LEFT RIGHT 5
LREM jobs:working 1 '{"id":1,"type":"email"}'
```

The task goes to a second list, in the same command. You only remove it from there when you finish. If the program dies, it continues in `jobs:working`, and another process returns to the queue what has been stopped for too long.

If you need this, consider a **stream**: it already does this control, with `XREADGROUP`, `XACK` and `XAUTOCLAIM` (see `redis-streams`).

### Tasks for later

A sorted set with the time as the score:

```text
ZADD jobs:later 1766620800000 '{"id":2,"type":"reminder"}'
```

Every second, a program moves to the normal queue what has already expired:

```lua
local jobs = redis.call('ZRANGE', KEYS[1], '-inf', ARGV[1], 'BYSCORE', 'LIMIT', 0, 100)
for _, job in ipairs(jobs) do
  redis.call('ZREM', KEYS[1], job)
  redis.call('RPUSH', KEYS[2], job)
end
return #jobs
```

It needs to be a script. With separate commands, if it dies between `ZREM` and `RPUSH`, the task disappears. It can run on all the servers: each task is moved only once.

### Every task can run twice

If the program finishes the work and dies **before** confirming, the task returns. No queue avoids this. Do the task in a way that repeating it does no harm:

- save the id of the task in the database, with a `unique`, together with the result;
- for payments, send the same idempotency key on each attempt.

### Errors

When failing, do not put it back immediately. Schedule it for later, increasing the wait: 10 s, 1 min, 10 min. After 5 attempts, move it to `jobs:failed`, and create an alert.

### Before writing yours

| Situation | Use |
|---|---|
| Node.js | BullMQ |
| Python | Celery or RQ |
| Java, .NET | a queue in the database, or RabbitMQ |
| The data is already in PostgreSQL | a table with `for update skip locked` |

The last one has a great advantage: the task is created in the **same transaction** as the data. With Redis, the order can be saved, and the task lost, if the program dies between the two.

## Trade-offs

- **Without the AOF turned on, a failure of Redis takes the queue** (see `redis-persistence-rdb-vs-aof`).
- **Do not share the Redis of the cache.** With the policy that deletes old keys, your queue can be deleted.
- **Watch the size,** with `LLEN jobs`. A queue that only grows means that there are not enough workers.

## Documentation Links

- [Josiah Carlson, "Redis in Action" (Manning, 2013) — Chapter 6, "Application components in Redis," section 6.4 "Task queues" (6.4.1 First-in, first-out queues; 6.4.2 Delayed tasks), p. 134-140](https://www.manning.com/books/redis-in-action) — doc
- [Redis Documentation — Redis job queue (use case guide)](https://redis.io/docs/latest/develop/use-cases/job-queue/) — doc
- [Redis Documentation — LPUSH](https://redis.io/docs/latest/commands/lpush/) — doc
- [Redis Documentation — BLPOP](https://redis.io/docs/latest/commands/blpop/) — doc
- [Redis Documentation — BLMOVE (non-deprecated replacement for BRPOPLPUSH)](https://redis.io/docs/latest/commands/blmove/) — doc
- [Redis Documentation — ZADD](https://redis.io/docs/latest/commands/zadd/) — doc
- [Redis Documentation — ZRANGEBYSCORE](https://redis.io/docs/latest/commands/zrangebyscore/) — doc
- [Redis Documentation — Redis Streams (consumer groups, at-least-once delivery)](https://redis.io/docs/latest/develop/data-types/streams/) — doc
