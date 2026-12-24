---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A script makes Redis read, decide and write without anyone entering in the middle. There are two ways: send the code from the application (`EVAL`), or install it on the server with a name (functions). This lesson compares the two, and shows why the first can disappear at any time.

## Use Cases

- Sell from a stock without going below zero.
- Share the same rule between applications in different languages.
- Discover why a script "disappeared" from the server.

## Deep Dive

I ran everything with Redis 8.12.

### A function

```lua
#!lua name=shop

redis.register_function('sell', function(keys, args)
  local stock = tonumber(redis.call('GET', keys[1]) or '0')
  local amount = tonumber(args[1])
  if stock < amount then
    return redis.error_reply('NO_STOCK')
  end
  return redis.call('DECRBY', keys[1], amount)
end)
```

Install it, and call it by name:

```bash
cat shop.lua | redis-cli -x FUNCTION LOAD REPLACE
redis-cli SET stock:42 5
redis-cli FCALL sell 1 stock:42 3
redis-cli FCALL sell 1 stock:42 3
```

The first sale left 2. The second answered `NO_STOCK`, and changed nothing. The `1` says how many of the arguments are keys. Always pass the keys this way, and never assemble the name inside the code: in a cluster, Redis needs to know them before.

### `EVAL` against function

| | `EVAL` / `EVALSHA` | Function |
|---|---|---|
| Where the code lives | in each application | on the server |
| After a restart | **lost** | saved, and goes to the replicas |
| Called by | the text, or a hash | name |
| Update | automatic, together with the application | `FUNCTION LOAD REPLACE` |

`EVALSHA` sends only the hash, to save network. But the server can forget the script. I ran `SCRIPT FLUSH`, which is equivalent to a restart:

```text
NOSCRIPT No matching script. Please use EVAL.
```

The code needs to expect this error, and send the entire text. Good client libraries already do this. The function continued there, even after a `FLUSHALL`.

### Installing with care

- Without `REPLACE`, installing again gives an error: `Library 'shop' already exists`.
- Install in the deploy, like a database migration, with the file in Git.
- Two versions of the application may be running at the same time. If you change the arguments, create a new name, `sell_v2`.

### A slow script blocks everyone

I ran one with an endless loop. The other clients received:

```text
BUSY Redis is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.
```

`SCRIPT KILL` solved it, because it had not written anything yet. If it had, the only way out would be to turn off the server without saving. So: few commands, no large loop, and nothing that grows with the data.

### Which one to use

- **Neither:** a ready command solves it. `INCR`, `SET ... NX`, `SET ... IFEQ`.
- **`EVAL`:** one application uses the script, and it lives together with the code. It is the simplest.
- **Function:** several applications use the same rule.

## Trade-offs

- **Business rules in Redis are difficult to test.** Keep there only what needs to be atomic.
- **In a cluster, install on each primary.** The functions do not spread by themselves among them.
- **It does not undo.** If the script fails in the middle, what it has already written remains. Check everything before writing.

## Documentation Links

- Maxwell Dayvson Da Silva et al., "Redis Essentials" (Packt, 2015) — Chapter 4, "Commands (Where the Wild Things Are)," "Scripting" and "Redis meets Lua," p. 86-90 — doc
- Josiah Carlson, "Redis in Action" (Manning, 2013) — Chapter 11, "Scripting Redis with Lua," section 11.1 "Adding functionality without writing C," p. 250-254 — doc
- [Redis Documentation — Introduction to Redis Functions (motivation, libraries, FUNCTION LOAD, flags, cluster propagation)](https://redis.io/docs/latest/develop/programmability/functions-intro/) — doc
- [Redis Documentation — FUNCTION LOAD command](https://redis.io/docs/latest/commands/function-load/) — doc
- [Redis Documentation — FCALL command](https://redis.io/docs/latest/commands/fcall/) — doc
- [Redis Documentation — FCALL_RO command](https://redis.io/docs/latest/commands/fcall_ro/) — doc
- [Redis Documentation — Introduction to Eval Scripts (EVAL, EVALSHA, SCRIPT LOAD)](https://redis.io/docs/latest/develop/programmability/eval-intro/) — doc
