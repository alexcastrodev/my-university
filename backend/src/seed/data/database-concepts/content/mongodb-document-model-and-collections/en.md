---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

MongoDB keeps documents, similar to JSON, without requiring you to declare the fields. It is comfortable, and it also accepts a field with a typing error in silence. This lesson shows the model, the types, and how to require a format when you need it.

## Use Cases

- Decide if MongoDB is suitable for an application.
- Keep money and dates in the right type.
- Prevent documents with missing fields.

## Deep Dive

I ran everything with MongoDB 8.3.

### A document

```javascript
db.orders.insertOne({
  customer: { id: 7, name: "Ana" },
  items: [
    { product: "keyboard", quantity: 1, price: NumberDecimal("49.90") },
    { product: "mouse", quantity: 2, price: NumberDecimal("19.90") }
  ],
  createdAt: new Date()
})
```

An order and its items stay together, and one read brings everything. In a relational database there would be two or three tables.

| Relational | MongoDB |
|---|---|
| Table | Collection |
| Row | Document |
| Column | Field, which can be missing or be a list |
| `join` | Data inside the document, or `$lookup` |

The collection is created on the first insertion.

### The errors that nobody tells you about

| What I did | What happened |
|---|---|
| Wrote `emial` in place of `email` | accepted |
| Searched in `db.usres`, which does not exist | an empty list, without an error |
| Kept `5` in one document and `"5"` in another | each search finds only one of them |

### Require a format

```javascript
db.createCollection("customers", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["email"],
      properties: { email: { bsonType: "string" } }
    }
  }
})
```

Now the insertion with `emial` gives `Document failed validation`. Start with the fields that would break the application, and leave the rest free.

### Types that matter

`0.1 + 0.2` with a common number gave `0.30000000000000004`. For money, use `NumberDecimal("0.1")` (the result was exactly `0.3`), or whole cents.

Keep dates as `Date`, and not text: only this way do time comparisons and automatic expiration work.

### The `_id`

Every document has one, and it does not repeat. If you do not send it, an `ObjectId` is created, which carries the creation time inside:

```javascript
db.orders.findOne()._id.getTimestamp()
```

It can be another value, such as an email or a UUID. It is not a secret: do not use it as protection for a link.

### The limit

A document goes up to **16 MB**. It seems like a lot, but a list that grows forever arrives there, and becomes slow well before (see `mongodb-schema-design-patterns`).

### When to choose it

| MongoDB goes well | A relational database goes better |
|---|---|
| Data read together, such as a catalog or a form | many relations crossed in all directions |
| Fields that vary from item to item | rules among tables, guaranteed by the database |

PostgreSQL with `jsonb` serves for many cases in the middle.

## Trade-offs

- **"Without a schema" is not true.** The schema exists in your code, and old documents continue with the old format.
- **Names of fields are repeated in each document.** The compression solves almost everything: do not shorten the names to save space.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 1-2, "Introduction" and "Getting Started", p. 24-49](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Documents](https://www.mongodb.com/docs/manual/core/document/) — doc
- [MongoDB Documentation — ObjectId](https://www.mongodb.com/docs/manual/reference/method/ObjectId/) — doc
- [MongoDB Documentation — Databases and Collections](https://www.mongodb.com/docs/manual/core/databases-and-collections/) — doc
- [MongoDB Documentation — BSON Types](https://www.mongodb.com/docs/manual/reference/bson-types/) — doc
- [MongoDB Documentation — Limits and Thresholds (namespace and database name limits)](https://www.mongodb.com/docs/manual/reference/limits/) — doc
- [MongoDB Documentation — Schema Validation](https://www.mongodb.com/docs/manual/core/schema-validation/) — doc
- [mongosh Documentation — Compatibility Changes with the Legacy mongo Shell](https://www.mongodb.com/docs/mongodb-shell/reference/compatibility/) — doc
