---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Pub/Sub delivers a message to whoever is listening **at that instant**, and keeps nothing. If the program was restarting, it will never know. This lesson shows exactly what is lost, for what it is excellent, and what to use when you cannot lose.

## Use Cases

- Warn all the servers to clear a local cache.
- Take a message from one web server to the users connected to another.
- Decide between Pub/Sub, streams and lists.

## Deep Dive

I ran everything with Redis 8.12.

```text
SUBSCRIBE news
PUBLISH news "new article"
```

```mermaid
sequenceDiagram
    participant P as Publisher
    participant R as Redis
    participant S as Subscriber

    P->>R: PUBLISH news "1"
    R-->>P: 0 (nobody was listening)
    S->>R: SUBSCRIBE news
    P->>R: PUBLISH news "2"
    R->>S: "2"
    S--xR: the connection falls
    P->>R: PUBLISH news "3"
    Note over S: never receives 1 or 3
```

### What I verified

| Situation | Answer of `PUBLISH` | Received? |
|---|---|---|
| Nobody listening | 0 | no |
| One listening | 1 | yes |
| It disconnected, and connected again later | 0 | **no, not even afterwards** |

The number of the answer says how many received it, and it does not say that they **processed** it. If the subscriber breaks in the middle, the message is gone.

### Slow subscribers are disconnected

The messages wait in the memory of the server. If a subscriber accumulates more than 32 MB, or 8 MB for 60 seconds, Redis closes its connection:

```text
CONFIG GET client-output-buffer-limit
```

So, on receiving, only put it in an internal queue, and process it outside. And after each reconnection, assume that something was lost: read the complete state again.

### Three good uses

- **Clear a local cache** on all the servers. If one misses it, the short deadline of the cache corrects it.
- **WebSocket with several servers:** each one subscribes, and passes to its own users.
- **"There is something new, go look":** the warning goes through Pub/Sub, and the data stays in the database. If the warning is lost, a check every minute recovers it.

The last pattern is the most useful: the message can be lost, because it is not the only copy.

### Warnings from Redis itself

It can publish when a key expires:

```text
CONFIG SET notify-keyspace-events Ex
PSUBSCRIBE __keyevent@0__:expired
```

It works, but it is the same Pub/Sub: whoever was off does not receive it. And the warning comes when Redis **removes** the key, which may be after the deadline. Do not use it to charge a payment or cancel an order.

### In a cluster

`PUBLISH` goes to all the servers of the cluster, and this limits the growth. `SPUBLISH` and `SSUBSCRIBE` keep the message only in the part responsible for that channel.

### Choose

| | Pub/Sub | Stream | List |
|---|---|---|---|
| Whoever was off receives it later | no | yes | yes |
| Several receive the same one | yes | yes, one group for each | no |
| Confirms that it processed | no | yes | no |

## Trade-offs

- **If losing a message matters, use a stream** (see `redis-streams`).
- **It keeps no history** for investigating a problem later.
- **Listening occupies a connection.** Use one only for this, separate from the pool of the commands.

## Documentation Links

- [Maxwell Dayvson Da Silva & Hugo Lopes Tavares, "Redis Essentials" (Packt Publishing, 2015) — Chapter 4, "Commands (Where the Wild Things Are)," section "Pub/Sub," p. 77-80](https://www.packtpub.com/product/redis-essentials/9781784392503) — doc
- [Josiah Carlson, "Redis in Action" (Manning, 2013) — Chapter 3, "Commands in Redis," section 3.6 "Publish/subscribe," p. 54-56](https://www.manning.com/books/redis-in-action) — doc
- [Redis Documentation — Redis Pub/sub](https://redis.io/docs/latest/develop/pubsub/) — doc
- [Redis Documentation — SUBSCRIBE](https://redis.io/docs/latest/commands/subscribe/) — doc
- [Redis Documentation — PUBLISH](https://redis.io/docs/latest/commands/publish/) — doc
- [Redis Documentation — PSUBSCRIBE](https://redis.io/docs/latest/commands/psubscribe/) — doc
- [Redis Documentation — PUBSUB](https://redis.io/docs/latest/commands/pubsub/) — doc
- [Redis Documentation — SSUBSCRIBE (Sharded Pub/Sub)](https://redis.io/docs/latest/commands/ssubscribe/) — doc
- [Redis Documentation — SPUBLISH (Sharded Pub/Sub)](https://redis.io/docs/latest/commands/spublish/) — doc
