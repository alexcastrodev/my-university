---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The aggregation is the `group by` and the `join` of MongoDB: the documents pass through a series of steps. The order of the steps changes the result and the time, and a missing index made the same `$lookup` more than 100 times slower. This lesson shows the steps most used, and their traps.

## Use Cases

- Add up sales by product or by month.
- Join data from two collections.
- Prepare a summary table for a report.

## Deep Dive

I ran everything with MongoDB 8.3.

### A series of steps

```javascript
db.orders.aggregate([
  { $match: { status: "paid" } },
  { $unwind: "$items" },
  { $group: { _id: "$items.product", sold: { $sum: "$items.quantity" } } },
  { $sort: { sold: -1 } },
  { $limit: 10 }
])
```

```mermaid
flowchart LR
    A["orders"] --> B["$match<br/>only the paid ones"]
    B --> C["$unwind<br/>one document per item"]
    C --> D["$group<br/>adds up by product"]
    D --> E["$sort and $limit<br/>the 10 largest"]
```

| Step | Does |
|---|---|
| `$match` | filters |
| `$project`, `$set` | choose or create fields |
| `$unwind` | opens a list: one document for each item |
| `$group` | groups and adds up |
| `$lookup` | brings from another collection |

Assemble it one step at a time, looking at the result with a `$limit` at the end.

### The order matters

With `$limit` before `$sort`, I received 2, 1, 0: the largest of the first three, and not the three largest. Limit after sorting.

Put `$match` first, where it can use an index. MongoDB already moves some by itself: with a `$set` of another field before the `$match`, it still used the index.

### `$lookup` needs an index

For 200 users, with 20,000 orders on the other side:

| Index on the field of the other collection | Time |
|---|---|
| Without | **576 ms** |
| With | **5 ms** |

```javascript
db.orders.aggregate([
  { $match: { status: "paid" } },
  { $lookup: { from: "customers", localField: "customerId", foreignField: "_id", as: "customer" } },
  { $set: { customer: { $first: "$customer" } } }
])
```

The result is always a list, even with a single item: that is what `$first` is for. If you need `$lookup` in every screen, perhaps the data should be together in the document.

### What disappears without warning

- **`$unwind` discards** documents with an empty or missing list. To keep them: `{ path: "$items", preserveNullAndEmptyArrays: true }`.
- **`$sum` ignores text.** With the values `1`, `"2"` and one missing, the sum was **1**, without an error, and the average was also 1.

### Running total

```javascript
db.sales.aggregate([
  { $setWindowFields: {
      sortBy: { day: 1 },
      output: { total: { $sum: "$value", window: { documents: ["unbounded", "current"] } } }
  } }
])
```

### Save the result

| | What it does with the destination |
|---|---|
| `$out` | **replaces the entire collection**: what was there disappears |
| `$merge` | updates or inserts, document by document |

For a report that opens a lot, schedule a `$merge` and read from the summary.

### Memory

Each step has a limit of 100 MB of memory. Above it, MongoDB uses the disk by itself (`allowDiskUseByDefault`), and becomes slow. A `$sort` followed by a `$limit` keeps only the first ones in memory: it passed where the same `$sort` without a limit gave an error.

## Trade-offs

- **A heavy report disturbs the application.** Execute it on a secondary, or outside peak hours.
- **Above about ten steps,** consider dividing it with `$merge`: it is easier to test.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 7, "Introduction to the Aggregation Framework", p. 182-219](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Aggregation Pipeline](https://www.mongodb.com/docs/manual/core/aggregation-pipeline/) — doc
- [MongoDB Documentation — Aggregation Pipeline Stages](https://www.mongodb.com/docs/manual/reference/operator/aggregation-pipeline/) — doc
- [MongoDB Documentation — Aggregation Pipeline Optimization](https://www.mongodb.com/docs/manual/core/aggregation-pipeline-optimization/) — doc
- [MongoDB Documentation — Aggregation Pipeline Limits](https://www.mongodb.com/docs/manual/core/aggregation-pipeline-limits/) — doc
- [MongoDB Documentation — `$unwind` (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/unwind/) — doc
- [MongoDB Documentation — `$group` (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/group/) — doc
- [MongoDB Documentation — `$merge` (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/merge/) — doc
- [MongoDB Documentation — On-Demand Materialized Views](https://www.mongodb.com/docs/manual/core/materialized-views/) — doc
- [MongoDB Atlas Documentation — `$search` aggregation stage](https://www.mongodb.com/docs/atlas/atlas-search/aggregation-stages/search/) — doc
- [MongoDB Atlas Documentation — `$vectorSearch` aggregation stage](https://www.mongodb.com/docs/atlas/atlas-vector-search/vector-search-stage/) — doc
