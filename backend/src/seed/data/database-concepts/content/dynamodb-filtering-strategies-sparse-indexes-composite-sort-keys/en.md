---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

DynamoDB has a filter, the `FilterExpression`, but it does not do what it seems: it reads everything, charges for everything, and only then throws away what does not serve. I asked for 2 orders and paid for 101. This lesson shows three ways of filtering with the key, paying only for what returns.

## Use Cases

- Search by state, by category or by period.
- Reduce the cost of a search with a filter.
- Understand why a page comes empty.

## Deep Dive

I ran everything in *DynamoDB Local*, with 50 users and 100 orders each.

### The filter that does not save

```javascript
const open = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :user",
  FilterExpression: "#status = :open",
  ExpressionAttributeNames: { "#status": "status" },
  ExpressionAttributeValues: { ":user": "USER#1", ":open": "OPEN" },
  ReturnConsumedCapacity: "TOTAL"
}))
```

| Search in the orders of a user | Read | Returned | Units |
|---|---|---|---|
| Without a filter | 101 | 101 | 12 |
| With a filter | 101 | **2** | **12** |
| Asking only for one field (`ProjectionExpression`) | 101 | 101 | 12 |

The filter only reduces what travels on the network. And it runs **after** the `Limit`: with `Limit: 10`, it reads 10 and filters them, so it may return zero, even with results ahead. In a filtered `Scan`, 4 of the 5 pages came empty.

It is fine when almost everything read is used.

### 1. Put the filter in the sort key

The order of the pieces matters: from the most general to the most specific.

| SK | What you can ask for |
|---|---|
| `ORDER#2026-03-15` | `begins_with(SK, "ORDER#2026-03")`: March |
| `Lisboa#1100` | `begins_with(SK, "Lisboa#")`: the stores of the city |

The March of one user cost 1.5 units, against 12 of everything. Finish the prefix with the separator: `Lisboa` without `#` would also bring `Lisboa Norte`.

It does not have "ends with" nor "contains": `contains` in the key gives an error.

### 2. An index with only what matters

An item only enters an index if it **has** the key fields of the index. It is an advantage: fill in only the open ones.

```javascript
const item = {
  PK: "USER#1", SK: "ORDER#2026-12-24#77", status: "OPEN",
  GSI1PK: "OPEN", GSI1SK: "2026-12-24#77"
}
```

| The 100 open orders of the store | Units |
|---|---|
| `Scan` with a filter | 586.5 |
| Sparse index | **12** |

When the order closes, remove the two fields, and it leaves the index.

### 3. An index with several fields

Since November 2025, an index accepts several fields in the key, without gluing texts:

```javascript
const byState = {
  IndexName: "byState",
  KeySchema: [
    { AttributeName: "tenant", KeyType: "HASH" },
    { AttributeName: "region", KeyType: "HASH" },
    { AttributeName: "status", KeyType: "RANGE" },
    { AttributeName: "at", KeyType: "RANGE" }
  ],
  Projection: { ProjectionType: "ALL" }
}
```

| Search | Result |
|---|---|
| `tenant`, `region` and `status` | works |
| Only `tenant` | error: all the `HASH` are required |
| `tenant`, `region` and `at`, without `status` | error: you cannot skip one |

In a new index, prefer this to the glued field. Each field continues with its type, and there is no copy to forget.

### Filters chosen by the user

A screen with ten optional filters does not combine with DynamoDB: each combination would be an index. Send the data to a search service, or use SQL.

## Trade-offs

- **Each index is a copy, paid for:** a write that touches the index consumed 2 units instead of 1.
- **The index comes late,** by milliseconds in general, and does not accept strong reading.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 13, "Strategies for filtering", p. 209-232](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Take Advantage of Sparse Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-indexes-general-sparse-indexes.html) — doc
- [AWS Documentation — Best Practices for Using Sort Keys to Organize Data](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-sort-keys.html) — doc
- [AWS Documentation — Overloading Global Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-gsi-overloading.html) — doc
- [AWS What's New — Amazon DynamoDB now supports multi-attribute composite keys in global secondary indexes (November 2025)](https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-dynamodb-multi-attribute-composite-keys-global-secondary-indexes) — doc
- [AWS Documentation — Best Practices for Using Secondary Indexes in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-indexes.html) — doc
- [AWS Documentation — Filter Expressions for Query and Scan](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.FilterExpression.html) — doc
