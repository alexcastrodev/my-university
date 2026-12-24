---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`MULTI` and `EXEC` look like a database transaction, but **do not undo anything** when a command fails. And a pipeline, which looks like the same thing, is only a way of traveling less through the network, up to 60 times faster. This lesson separates the two, and shows what to use to decide something with safety.

## Use Cases

- Send hundreds of commands without waiting one by one.
- Take a unit from the stock without selling more than there is.
- Know what happens when a command fails in the middle.

## Deep Dive

I ran everything with Redis 8.12.

### Pipeline: fewer trips

Without it, each command waits for the answer of the previous one. With it, 100 go together:

| One client only | `SET` per second |
|---|---|
| One by one | 32,000 |
| Groups of 100 | **1,984,000** |

This was on the same machine. With a real network, the difference tends to be greater. The client libraries have it ready. Use groups of a few hundred or thousand, because the answers stay in memory until the end.

A pipeline **is not** a transaction: commands from other clients can enter in the middle.

### `MULTI`: nobody enters in the middle, but it does not undo

```text
SET a 10
SET name ana
MULTI
INCR a
INCR name
INCR a
EXEC
```

The second `INCR` fails, because `name` is not a number:

```text
11
ERR value is not an integer or out of range
12
```

`a` stayed at **12**. The other commands were executed, and nothing was undone. Check each answer of the `EXEC`.

An error in the **name** of the command is different: Redis notices it before, and refuses everything (`EXECABORT`).

### Decide with the value read

Inside `MULTI` you cannot read a value and decide: the answers only come at the end. There are three ways out.

**1. `WATCH`:** the `EXEC` only happens if nobody has changed the key.

```text
WATCH stock:42
GET stock:42
MULTI
SET stock:42 0
EXEC
```

```mermaid
sequenceDiagram
    participant A as Client A
    participant R as Redis
    participant B as Client B

    A->>R: WATCH stock:42
    A->>R: GET stock:42
    B->>R: SET stock:42 5
    A->>R: MULTI, SET stock:42 0, EXEC
    R-->>A: nil, nothing executed
    Note over A: read again and repeat
```

You need to write the repetition. With a lot of competition for the same key, it repeats many times.

**2. A script:** it runs entirely inside Redis, without anyone in the middle.

```lua
local stock = tonumber(redis.call('GET', KEYS[1]) or '0')
if stock <= 0 then return -1 end
return redis.call('DECR', KEYS[1])
```

I had 100 units, and 5 programs made 200 attempts at the same time. The stock ended at **0**, and never became negative.

**3. A ready command:** in version 8.4, `SET` learned to compare. It is the simplest when you only exchange a value:

```text
SET order:9 paid IFEQ pending
```

It only writes if the current value is `pending`. It also worked on Valkey 9.2.

### Choose

| You want | Use |
|---|---|
| Speed | pipeline |
| Several writes that appear together | `MULTI` |
| Read, decide, write | script, or `IFEQ` |

## Trade-offs

- **A slow script blocks everyone.** Another client received `BUSY Redis is busy running a script`. Do not do large loops in it.
- **In a cluster, all the keys need to be in the same slot,** in `MULTI` and in scripts.
- **If you need to undo, use a relational database.**

## Documentation Links

- Maxwell Dayvson Da Silva & Hugo Lopes Tavares, "Redis Essentials" (Packt, 2015) — Chapter 4, "Commands (Where the Wild Things Are)," sections "Transactions" and "Pipelines," p. 81-85 — doc
- Josiah Carlson, "Redis in Action" (Manning, 2013) — Chapter 3.7.2 "Basic Redis transactions," p. 58-60, and Chapter 4.5 "Non-transactional pipelines," p. 84-87 — doc
- [Redis Documentation — Transactions (MULTI, EXEC, DISCARD, WATCH, errors inside a transaction, optimistic locking, Redis scripting and transactions)](https://redis.io/docs/latest/develop/using-commands/transactions/) — doc
- [Redis Documentation — SET command (IFEQ/IFNE/IFDEQ/IFDNE compare-and-set options, Redis 8.4+)](https://redis.io/docs/latest/commands/set/) — doc
- [Redis Documentation — Scripting with Lua (EVAL, atomicity guarantees)](https://redis.io/docs/latest/develop/programmability/eval-intro/) — doc
- [Redis Documentation — Redis Functions (FUNCTION LOAD, FCALL, Redis 7.0+)](https://redis.io/docs/latest/develop/programmability/functions-intro/) — doc
- [Redis Blog — "You Don't Need Transaction Rollbacks in Redis"](https://redis.io/blog/you-dont-need-transaction-rollbacks-in-redis/) — doc
