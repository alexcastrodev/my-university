---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Inserting, changing and deleting in MongoDB is simple, but three details lose data: `replaceOne` erases the fields that you did not send, an insertion in batches stops in the middle, and an `undefined` in a filter deletes what it should not. This lesson shows each one happening.

## Use Cases

- Change only one field of a document.
- Insert many documents, some repeated.
- Increment a counter without losing counts.

## Deep Dive

I ran everything with MongoDB 8.3, in `mongosh`.

### Change a field, or exchange everything

The document was `{ _id: 1, name: "ana", email: "e", age: 3 }`:

| Command | How it ended up |
|---|---|
| `replaceOne({ _id: 1 }, { age: 4 })` | `{ _id: 1, age: 4 }`: **the name and the email disappeared** |
| `updateOne({ _id: 1 }, { $set: { age: 4 } })` | only `age` changed |

Use `updateOne` with `$set`. The `save` of Spring Data MongoDB does the first: reading, changing in memory and saving everything also erases what another person changed in the meantime.

### Operators

```javascript
db.customers.updateOne({ _id: 1 }, { $set: { name: "Bia" } })
db.pages.updateOne({ url: "/home" }, { $inc: { views: 1 } }, { upsert: true })
db.users.updateOne({ _id: 1 }, { $push: { logins: { $each: [new Date()], $slice: -5 } } })
```

`$inc` adds in the database, so two simultaneous requests count two. `$push` with `$slice: -5` keeps only the last five. `upsert` creates the document if it does not exist; put a unique index on the field, because without it two simultaneous requests may create two.

`updateOne` changes **one**, even if the filter finds three. For all, `updateMany`.

### Nothing found is not an error

An `update` for someone who does not exist gives no error. Look at the answer:

```javascript
const r = db.customers.updateOne({ _id: 99 }, { $set: { name: "Leo" } })
r.matchedCount   // 0: nobody with this _id
```

This also serves to protect a rule, without a transaction: withdraw only if there is a balance.

```javascript
db.accounts.updateOne({ _id: "a", balance: { $gte: 100 } }, { $inc: { balance: -100 } })
```

### Insert many

I inserted three, and the second was repeated:

| | Saved |
|---|---|
| Default | **1**: it stops at the first error |
| `{ ordered: false }` | 2: it continues with the others |

In both there is an error to handle. What was saved before is not undone.

### The filter with `undefined`

`deleteMany({ name: undefined })` treated `undefined` as `null`, and **deleted all the documents without the field `name`**. If the value comes from a request, verify it before. And before a `deleteMany`, execute a `countDocuments` with the same filter.

### Read and change together

```javascript
db.counters.findOneAndUpdate({ _id: "invoice" }, { $inc: { n: 1 } }, { returnDocument: "after", upsert: true })
```

Without `returnDocument: "after"`, the answer is the document **before** the change.

## Trade-offs

- **`drop()` is much faster than `deleteMany({})`,** but also deletes the indexes and the validation.
- **For data that expires,** a TTL index deletes by itself.
- **Each command is atomic in one document.** For two documents, see `mongodb-multi-document-transactions`.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 3, "Creating, Updating, and Deleting Documents", p. 29-51](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Insert Documents](https://www.mongodb.com/docs/manual/tutorial/insert-documents/) — doc
- [MongoDB Documentation — Update Documents](https://www.mongodb.com/docs/manual/tutorial/update-documents/) — doc
- [MongoDB Documentation — db.collection.findOneAndUpdate() (returnDocument vs. returnNewDocument)](https://www.mongodb.com/docs/manual/reference/method/db.collection.findOneAndUpdate/) — doc
- [MongoDB Documentation — $setOnInsert](https://www.mongodb.com/docs/manual/reference/operator/update/setOnInsert/) — doc
- [mongosh Documentation — Compatibility Changes with Legacy mongo Shell (deprecated insert/update/remove/save)](https://www.mongodb.com/docs/mongodb-shell/reference/compatibility/) — doc
- [MongoDB Documentation — Operational Limits (16 MB BSON document, 100,000 writes per batch)](https://www.mongodb.com/docs/manual/reference/limits/) — doc
