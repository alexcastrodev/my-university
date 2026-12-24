---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A stream is a queue that keeps the messages, delivers each one to a member of the group, and remembers who has not yet confirmed. If a consumer dies, another recovers its messages. This lesson provokes this death, and shows a trap that makes the stream grow without limit.

## Use Cases

- Process orders with several consumers without losing any.
- Deliver the same event to two different systems.
- Recover the messages from a consumer that died.

## Deep Dive

I ran everything with Redis 8.12.

```mermaid
flowchart LR
    P["Application"] -->|XADD| S[("stream orders")]
    S -->|XREADGROUP| A1["Billing 1"]
    S -->|XREADGROUP| A2["Billing 2"]
    S -->|XREADGROUP| E1["Shipping"]
    A1 -.->|"XACK"| S
    A1 --x X["dies without confirming"]
    X -.->|XAUTOCLAIM| A2
```

### The four commands

```text
XGROUP CREATE orders billing 0 MKSTREAM
XADD orders * id 1 total 90
XREADGROUP GROUP billing c1 COUNT 10 BLOCK 5000 STREAMS orders >
XACK orders billing 1798090942576-0
```

- `XADD` adds, and `*` creates the id with the time.
- `>` asks for messages that nobody in the group has received yet.
- `XACK` says "I finished". Only then does the message leave the pending list.

Each **group** receives everything. Within the group, each message goes to only one consumer.

### A consumer dies

There were 3 messages. `c1` received 2 and died without confirming. Then `c2` asked for new ones with `>`, and received **only the third**. The two of `c1` are not lost, but nobody will process them by themselves:

```text
XPENDING orders billing
XAUTOCLAIM orders billing c2 60000 0
```

`XAUTOCLAIM` transfers to `c2` everything that has been stopped for more than 60 seconds. In my test, it received the two with their data. **Run this periodically**, or the messages of a dead consumer stay there forever.

Since version 8.4, one command does both things, the old ones and the new ones:

```text
XREADGROUP GROUP billing c2 CLAIM 60000 COUNT 10 STREAMS orders >
```

### Each message can arrive twice

If the consumer charged the client and died **before** the `XACK`, another one will charge again. The stream guarantees "at least once". Save the id of the order in the same transaction as the charge, with a `unique`, and ignore the repeated one.

And count the attempts: `XPENDING orders billing - + 10` shows how many times each was delivered. After 5, take it to another stream and warn someone. Otherwise, a message with an error returns forever.

### Confirming does not delete

`XACK` only takes the message out of the pending list. **The stream continues growing.** With 100,000 small messages, there was already 1.2 MB. Limit it when adding:

```text
XADD orders MAXLEN ~ 100000 * id 2 total 50
```

The `~` lets Redis cut in whole blocks, faster. But each command cuts only a part: with 100,000 messages and a limit of 1,000, the first `XADD` left **90,001**. It arrives at the limit after some writes.

Careful: the limit also deletes messages **not yet processed**. Choose a size for many hours of delay.

### Compare

| | Redis Stream | Kafka or RabbitMQ |
|---|---|---|
| You already have Redis | nothing new to maintain | one more system |
| Volume | what fits in memory | disk, days or months |
| Loss in a failure | depends on your persistence | made for not losing |

## Trade-offs

- **Turn on the AOF.** Without it, killing the process takes the entire queue (see `redis-persistence-rdb-vs-aof`).
- **The order is only guaranteed with one consumer.** With several, the second can finish before.
- **Give fixed names to the consumers.** With a random name at each start, the old ones accumulate in the group.

## Documentation Links

- [Redis Documentation — Redis Streams](https://redis.io/docs/latest/develop/data-types/streams/) — doc
- [Redis Documentation — XADD](https://redis.io/docs/latest/commands/xadd/) — doc
- [Redis Documentation — XREAD](https://redis.io/docs/latest/commands/xread/) — doc
- [Redis Documentation — XGROUP CREATE](https://redis.io/docs/latest/commands/xgroup-create/) — doc
- [Redis Documentation — XREADGROUP](https://redis.io/docs/latest/commands/xreadgroup/) — doc
- [Redis Documentation — XACK](https://redis.io/docs/latest/commands/xack/) — doc
- [Redis Documentation — XPENDING](https://redis.io/docs/latest/commands/xpending/) — doc
- [Redis Documentation — XCLAIM](https://redis.io/docs/latest/commands/xclaim/) — doc
- [Redis Documentation — XAUTOCLAIM](https://redis.io/docs/latest/commands/xautoclaim/) — doc
- [Redis Documentation — Pub/Sub (delivery semantics)](https://redis.io/docs/latest/develop/pubsub/) — doc
