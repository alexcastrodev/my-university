---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In a replica set you choose, for each operation, how much certainty you want, and where to read. I wrote and read immediately in a secondary: in 132 of 300 times, the data **was not there**. This lesson shows how to connect, and how to choose without surprises.

## Use Cases

- Write the connection address of the application.
- Decide if you can read from the secondaries.
- Understand data that "disappears" right after being saved.

## Deep Dive

I ran everything with MongoDB 8.3 and three nodes, on the same machine.

### Connect

```text
mongodb://m1:27017,m2:27017,m3:27017/shop?replicaSet=rs0
```

Put several servers: the driver uses any that answers to discover the others, and follows the primary when it changes. With a single one, if it is down when the application starts, there is no connection. The form `mongodb+srv://...`, of Atlas, does this through DNS.

Create **one** `MongoClient` per application, and not per request: it keeps the open connections.

### How many need to confirm

```mermaid
sequenceDiagram
    participant A as Application
    participant P as Primary
    participant S as Two secondaries
    A->>P: write with w majority
    P->>S: copies
    S-->>P: one confirms
    P-->>A: ok, 2 of 3 have it
```

| `w` | 500 writes | Risk |
|---|---|---|
| `1` | 206 to 241 ms | an accepted write can be undone |
| `"majority"` (the default) | 600 to 756 ms | none, with a majority alive |

Over a real network the difference is the travel time to the second closest node. Keep the default, and use `w: 1` only for data that can be lost, such as counting visits.

Put a deadline, to not wait forever:

```javascript
db.orders.insertOne({ total: 50 }, { writeConcern: { w: "majority", wtimeout: 5000 } })
```

If the deadline passes, the write **was not cancelled**: it may still be confirmed. Do not repeat without a unique identifier.

### Where to read

By default, from the primary. The option `readPreference=secondaryPreferred` divides the readings, but they come late:

| I wrote, and read in a secondary | Did not find |
|---|---|
| Write with `w: 1` | **132 of 300** |
| Write with `w: "majority"` | 4 of 300 |
| Session with causal consistency | **0** |

The majority does not solve everything: the third node can be the one that answers.

```javascript
const session = db.getMongo().startSession({ causalConsistency: true })
const orders = session.getDatabase("shop").orders
orders.insertOne({ _id: 1 }, { writeConcern: { w: "majority" } })
orders.find({ _id: 1 }).readPref("secondary").readConcern("majority").toArray()
```

In a session, the secondary waits until it has your write before answering.

### When to read from secondaries

| Good | Bad |
|---|---|
| Heavy reports | the screen right after saving |
| Users far away, close to a secondary | gaining capacity |

About the last one: if two nodes divide 100% of the work, when one falls the other does not support it. To grow, see `mongodb-sharding-architecture`.

### `readConcern`

| | Guarantees |
|---|---|
| `local` (the default) | the most recent of that node, which can still be undone |
| `majority` | only what will not be undone |
| `linearizable` | the most recent of all, in the primary, and slow |

## Trade-offs

- **The driver repeats once by itself** (`retryWrites`). For a longer failure, the application needs to handle the error.
- **Set `serverSelectionTimeoutMS`.** The default is 30 seconds, and a user does not wait that long.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 12, "Connecting to a Replica Set from Your Application", p. 261-270](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Write Concern](https://www.mongodb.com/docs/manual/reference/write-concern/) — doc
- [MongoDB Documentation — Default MongoDB Read Concerns/Write Concerns](https://www.mongodb.com/docs/manual/reference/mongodb-defaults/) — doc
- [MongoDB Documentation — Read Preference](https://www.mongodb.com/docs/manual/core/read-preference/) — doc
- [MongoDB Documentation — Retryable Writes](https://www.mongodb.com/docs/manual/core/retryable-writes/) — doc
- [MongoDB Documentation — Connection String URI Format](https://www.mongodb.com/docs/manual/reference/connection-string/) — doc
- [MongoDB Documentation — Replica Set Configuration Reference](https://www.mongodb.com/docs/manual/reference/replica-configuration/) — doc
- [MongoDB Documentation — Configure Replica Set Tag Sets](https://www.mongodb.com/docs/manual/tutorial/configure-replica-set-tag-sets/) — doc
