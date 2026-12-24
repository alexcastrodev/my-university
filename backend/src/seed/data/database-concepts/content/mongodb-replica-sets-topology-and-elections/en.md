---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A replica set is a group of MongoDB servers with the same data. If the main one falls, another takes its place by itself. In my test this took 11 seconds, and no write was lost. But another test shows a write that was accepted, and then **deleted**. This lesson shows the two.

## Use Cases

- Keep the application running when a server falls.
- Decide how many servers to have, and where.
- Understand why a piece of data disappeared after a failure.

## Deep Dive

I ran everything with MongoDB 8.3 and three nodes.

### Who does what

```mermaid
flowchart LR
    A["Application"] -->|"writes and reads"| P["Primary"]
    P -->|"copies the operations"| S1["Secondary"]
    P -->|"copies the operations"| S2["Secondary"]
```

Only the primary accepts writes. The secondaries copy the list of its operations, the *oplog*, and apply them in order.

```javascript
rs.initiate({
  _id: "rs0",
  members: [
    { _id: 0, host: "m1:27017", priority: 2 },
    { _id: 1, host: "m2:27017" },
    { _id: 2, host: "m3:27017" }
  ]
})
```

Use `rs.status()` to see the state of each one.

### The election

The nodes talk every 2 seconds. If the primary does not answer for 10, one of the others asks for votes. It needs **more than half** of the total:

| Nodes | Majority | Can lose |
|---|---|---|
| 1 | 1 | 0 |
| 2 | 2 | **0** |
| 3 | 2 | 1 |
| 5 | 3 | 2 |

Two are no better than one. Four tolerate the same as three.

### Test 1: I killed the primary

An application wrote non-stop, with the default configuration:

| | |
|---|---|
| Writes that gave an error | 0 |
| Longest wait for one write | **10.7 seconds** |
| Writes lost | 0 |

The driver waited for the new primary, and tried again by itself. In a planned exchange, with `rs.stepDown()`, the wait was 0.5 seconds: use it for maintenance.

### Test 2: only one left

I killed two of three. The one that was left did **not** become the primary: it refuses writes (`NotWritablePrimary`), and accepts reads if you allow secondaries. It is on purpose: it does not know if the others died, or if it is the one that is isolated.

### Test 3: the write that was deleted

I isolated the primary from the network, and wrote in it:

| Write | Answer |
|---|---|
| `w: 1` | accepted |
| `w: "majority"` | error: `WriteConcernTimeout` |

The other two elected a new primary. When the old one returned, both writes **disappeared** from the collection: it undid what the others did not have. A copy stayed in a file, in the folder `rollback` of the server.

Therefore the default is `w: "majority"`: whoever receives "ok" does not lose. The one with an error may or may not have been saved: try again in a way that does not duplicate.

### Where to place them

Three servers, in three different places (zones). If two are in the same place and it falls, you lose the majority.

An *arbiter* votes but does not have data. It seems like savings, but with one data node down there is no majority to confirm writes. Prefer three nodes with data.

## Trade-offs

- **A replica is not a backup.** A `deleteMany` by mistake is copied to all in milliseconds.
- **The oplog has a limited size.** A node that stays away longer than it covers needs to copy everything again.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 10-11, "Setting Up a Replica Set" and "Components of a Replica Set", p. 227-259](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Replica Sets](https://www.mongodb.com/docs/manual/replication/) — doc
- [MongoDB Documentation — Replica Set Elections](https://www.mongodb.com/docs/manual/core/replica-set-elections/) — doc
- [MongoDB Documentation — Replica Set Members](https://www.mongodb.com/docs/manual/core/replica-set-members/) — doc
- [MongoDB Documentation — Replica Set Arbiter](https://www.mongodb.com/docs/manual/core/replica-set-arbiter/) — doc
- [MongoDB Documentation — Delayed Replica Set Members](https://www.mongodb.com/docs/manual/core/replica-set-delayed-member/) — doc
- [MongoDB Documentation — Replica Set Rollbacks](https://www.mongodb.com/docs/manual/core/replica-set-rollbacks/) — doc
- [MongoDB Documentation — Replica Set Limits](https://www.mongodb.com/docs/manual/reference/limits/#replica-sets) — doc
- [MongoDB Documentation — Replica Set Configuration Reference](https://www.mongodb.com/docs/manual/reference/replica-configuration/) — doc
