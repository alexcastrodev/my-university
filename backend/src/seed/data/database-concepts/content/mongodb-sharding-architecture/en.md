---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Sharding divides a collection among several servers, when one is no longer enough. The search that includes the division key goes to one server. The one that does not goes to **all**, and stops when any one of them is down. This lesson shows the pieces, and tests a failure.

## Use Cases

- Know if you already need sharding.
- Understand why some searches became slower afterwards.
- Predict what stops when a shard falls.

## Deep Dive

I ran everything with MongoDB 8.3 and two shards.

### The pieces

```mermaid
flowchart LR
    A["Application"] --> M["mongos<br/>the router"]
    C["Config servers<br/>who has what"] --> M
    M -->|"with the shard key"| S1["Shard 1<br/>a replica set"]
    M -->|"without the key: all"| S2["Shard 2<br/>a replica set"]
```

| Piece | Does |
|---|---|
| Shard | keeps a part of the data. It is an entire replica set |
| `mongos` | receives the search, and forwards it. The application only talks to it |
| Config servers | keep the map of who has what |

In production, with three nodes in each, two shards already ask for 9 servers, besides the `mongos`. It is a lot of machine to take care of.

### Divide a collection

```javascript
sh.shardCollection("app.orders", { user: "hashed" })
```

40,000 documents were divided into 20,140 and 19,860. The division happens in ranges of the key, the *chunks* (up to 128 MB, by default), and a process called *balancer* moves them by itself to keep the shards similar.

A collection for which you do not do this stays entire in a single shard.

### One shard, or all?

```javascript
db.orders.find({ user: "u5" }).explain().queryPlanner.winningPlan.stage
```

| Search | Goes to |
|---|---|
| `{ user: "u5" }`, the key | `SINGLE_SHARD`: one |
| `{ country: "PT" }` | `SHARD_MERGE`: all |
| a range of `user`, with a hash key | `SHARD_MERGE`: all |

A search that goes to all does not get faster with more shards. If most of yours are like this, the key is wrong.

### One shard went down

Shard 2 fell, entire:

| Search | Result |
|---|---|
| 6 searches by the key | 3 answered, 3 failed |
| Without the key | **error**, even with half of the data available |
| Without the key, with `allowPartialResults: true` | answers with what there is |

That is why each shard needs to be a replica set.

### What changes in the application

- A unique index needs to begin with the shard key. A unique email, in a collection divided by `user`, is refused (`CannotCreateIndex`).
- A transaction between shards works, but is slower.
- Take care with joins: `$lookup` may need to ask all the shards.

### Do you need it?

Before, in this order: the right indexes, a larger machine, deleting or archiving old data. One replica set with a few terabytes is common. Shard when the data that is used does not fit in the memory of the largest machine that you accept paying for, or when the writes exceed one primary.

## Trade-offs

- **It is possible to go back** (`unshardCollection`, since version 8.0), but moving everything takes time and disk.
- **The most important decision is the key.** See `mongodb-choosing-a-shard-key`.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 14-15, "Introduction to Sharding" and "Configuring Sharding", p. 289-317](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Sharded Cluster Components](https://www.mongodb.com/docs/manual/core/sharded-cluster-components/) — doc
- [MongoDB Documentation — Config Servers](https://www.mongodb.com/docs/manual/core/sharded-cluster-config-servers/) — doc
- [MongoDB Documentation — Sharded Cluster Query Routing (mongos)](https://www.mongodb.com/docs/manual/core/sharded-cluster-query-router/) — doc
- [MongoDB Documentation — Sharded Cluster Balancer](https://www.mongodb.com/docs/manual/core/sharding-balancer-administration/) — doc
- [MongoDB Documentation — Data Partitioning with Chunks](https://www.mongodb.com/docs/manual/core/sharding-data-partitioning/) — doc
- [MongoDB Documentation — Modify Range Size in a Sharded Cluster](https://www.mongodb.com/docs/manual/tutorial/modify-chunk-size-in-sharded-cluster/) — doc
- [MongoDB Documentation — Convert a Replica Set to a Sharded Cluster](https://www.mongodb.com/docs/manual/tutorial/convert-replica-set-to-replicated-shard-cluster/) — doc
