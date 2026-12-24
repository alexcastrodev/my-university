---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A change in one document is always complete. For two documents, you need a transaction, and MongoDB has them. But, in my test, two transactions at the same time left a hospital **without any doctor on duty**, without any error. This lesson shows how to use them, and what they do not protect.

## Use Cases

- Transfer a value between two accounts.
- Save an order and reduce the stock together.
- Handle a `WriteConflict` error.

## Deep Dive

I ran everything with MongoDB 8.3.

### First, see if you need it

This is already atomic, without a transaction:

```javascript
db.orders.insertOne({ customer: 7, items: [{ p: 1 }, { p: 2 }], total: 50 })
db.stock.updateOne({ _id: 1, quantity: { $gte: 2 } }, { $inc: { quantity: -2 } })
```

If the data that change together stay in the same document, you do not need a transaction. It is the main reason to model this way.

### A transaction

```javascript
const session = db.getMongo().startSession()
const accounts = session.getDatabase("bank").accounts

session.withTransaction(() => {
  const r = accounts.updateOne({ _id: "a", balance: { $gte: 10 } }, { $inc: { balance: -10 } })
  if (r.modifiedCount === 0) throw new Error("no balance")
  accounts.updateOne({ _id: "b" }, { $inc: { balance: 10 } })
})
```

If something throws an error, nothing is saved. Before the commit, whoever reads from outside sees the old value: in my test, 100, and only afterwards 90.

It needs a *replica set*, even of a single node. Without it, the error is `This MongoDB deployment does not support retryable writes`. In Atlas there already is one. On your machine, start it with `--replSet` and execute `rs.initiate()`.

### The conflict

```mermaid
sequenceDiagram
    participant A as Transaction 1
    participant M as MongoDB
    participant B as Transaction 2
    A->>M: changes account a
    B->>M: changes account a
    M-->>B: WriteConflict, immediately
    A->>M: commit
    B->>M: starts again
```

The second does not wait: it receives the error `WriteConflict`, with the label `TransientTransactionError`, which means "try everything again". `withTransaction` does it by itself. That is why the function can execute **more than once**: do not send emails or call other systems in it.

### What it does not protect

Rule: there must always be a doctor on duty. There are two. Each one, in their transaction, counts two and leaves:

| | Result |
|---|---|
| Transaction 1 | commit accepted |
| Transaction 2 | commit accepted |
| Doctors on duty | **0** |

Each one changed a **different** document, so there was no conflict. To protect, make both write in the same place, like a counter in the document of the shift:

```javascript
shifts.updateOne({ _id: "night", onDuty: { $gt: 1 } }, { $inc: { onDuty: -1 } })
```

### Limits

- **60 seconds** at most, by default. Above that it is cancelled.
- Short, and with few documents: while it is open, the server keeps the old versions.
- Pass the session to **each** operation. The one without the session stays outside the transaction, without warning.

## Trade-offs

- **If almost everything needs a transaction,** the model or the choice of database deserves a review.
- **Between services, it does not serve.** For this, see the saga pattern.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 8, "Transactions", p. 199-206](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Transactions](https://www.mongodb.com/docs/manual/core/transactions/) — doc
- [MongoDB Documentation — Production Considerations (Transactions)](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/) — doc
- [MongoDB Documentation — Production Considerations (Sharded Clusters)](https://www.mongodb.com/docs/manual/core/transactions-sharded-clusters/) — doc
- [MongoDB Documentation — Limits and Thresholds (16 MB BSON document size)](https://www.mongodb.com/docs/manual/reference/limits/) — doc
- [MongoDB Documentation — Driver Compatibility Reference](https://www.mongodb.com/docs/drivers/) — doc
- [MongoDB Documentation — Read Concern](https://www.mongodb.com/docs/manual/reference/read-concern/) — doc
- [MongoDB Documentation — Write Concern](https://www.mongodb.com/docs/manual/reference/write-concern/) — doc
