---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In MongoDB, the most important decision is what stays **inside** the document and what goes to another collection. A list that grows without limit made each change 16 times slower in my test. This lesson gives a simple rule to decide, and the patterns most used.

## Use Cases

- Model orders, comments or messages.
- Correct a document that grew too much.
- Decide between repeating a piece of data and searching for it.

## Deep Dive

I ran the tests with MongoDB 8.3.

### Start with the screens

In a relational database, you start with the data. Here, start with the questions: what does each screen read, and how often? **What is read together stays together.**

```mermaid
flowchart TD
    A["Is it read together with the main document?"] -->|"no"| R["Another collection"]
    A -->|"yes"| B["Can the list grow without a limit?"]
    B -->|"yes"| R
    B -->|"no"| C["Does it change alone, in many places?"]
    C -->|"yes"| R
    C -->|"no"| E["Inside the document"]
```

| Relation | Example | Where |
|---|---|---|
| One to few | addresses of a customer | inside |
| One to many | items of an order | inside, because an order ends |
| One to thousands or more | messages of a conversation | another collection, with the `conversationId` |

### Inside is one read

500 orders with 50 items each: 95 ms inside the document, and 122 ms in a separate collection, with an index. The difference is small when everything is in memory. On a disk, the 50 separate documents can be in 50 places. And inside the document, saving the order and the items is a single atomic operation.

### The list that grows

I added 200 items to a list, one at a time:

| Size of the list | Time |
|---|---|
| Small | 187 ms |
| 150,000 items | **2,993 ms** |

The entire document is rewritten at each change. And at 16 MB it stops accepting. If it can grow, use another collection from the start.

### Patterns that solve almost everything

**Subset:** the last 5 comments inside the product, and all of them in another collection. The screen opens with one read.

```javascript
db.products.updateOne(
  { _id: 1 },
  { $push: { lastComments: { $each: [{ author: "Ana", text: "Good" }], $slice: -5 } } }
)
```

**Repeated copy:** save the name of the customer in the order, together with the `customerId`. If the name changes, does the old order need to change? For the price of the item, the answer is no: the copy is **right**, because it is the price of the day.

**Ready calculation:** save `commentCount` and `averageScore`, updated at each comment, in place of adding up at each view.

**Version:** put `schemaVersion: 2` in the document. The code knows how to read both formats, and converts the old one when saving it.

### Many to many

Students and classes: save in the student the list of ids of the classes (few), with an index on it. The reverse search, "who is in this class", uses this same index. Do not keep the list on both sides, unless you accept updating both.

### What to avoid

- One collection per customer or per day: thousands of collections weigh on the server.
- Field names that are data, like `{ "2026-12-24": 10 }`: a common index does not serve for them. Use `[{ day: ..., value: 10 }]`.
- Copying the relational model table by table: you pay for `$lookup` in everything.

## Trade-offs

- **A repeated copy gets old.** Write down who updates each one, and how.
- **Changing the model later is work.** It is worth testing with realistic quantities at the beginning.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 9, "Application Design", p. 228-245](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Data Modeling Introduction](https://www.mongodb.com/docs/manual/core/data-modeling-introduction/) — doc
- [MongoDB Documentation — Model One-to-Many Relationships with Embedded Documents](https://www.mongodb.com/docs/manual/tutorial/model-embedded-one-to-many-relationships-between-documents/) — doc
- [MongoDB Documentation — Model One-to-Many Relationships with Document References](https://www.mongodb.com/docs/manual/tutorial/model-referenced-one-to-many-relationships-between-documents/) — doc
- [MongoDB Documentation — Schema Validation](https://www.mongodb.com/docs/manual/core/schema-validation/) — doc
- [MongoDB Documentation — Time Series Collections](https://www.mongodb.com/docs/manual/core/timeseries-collections/) — doc
- [MongoDB Documentation — TTL Indexes](https://www.mongodb.com/docs/manual/core/index-ttl/) — doc
- [MongoDB Documentation — Capped Collections](https://www.mongodb.com/docs/manual/core/capped-collections/) — doc
- [MongoDB Documentation — Read Concern](https://www.mongodb.com/docs/manual/reference/read-concern/) — doc
- [MongoDB Documentation — $lookup (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/lookup/) — doc
- [MongoDB Documentation — $unionWith (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/unionWith/) — doc
- [MongoDB Documentation — Limits and Thresholds (16 MB BSON document size)](https://www.mongodb.com/docs/manual/reference/limits/) — doc
- [MongoDB Blog — Building with Patterns: A Summary](https://www.mongodb.com/blog/post/building-with-patterns-a-summary) — doc
- [MongoDB Drivers — Connection Monitoring and Pooling specification](https://github.com/mongodb/specifications/blob/master/source/connection-monitoring-and-pooling/connection-monitoring-and-pooling.md) — doc
