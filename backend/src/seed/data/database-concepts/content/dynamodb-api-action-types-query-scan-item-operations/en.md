---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The DynamoDB API is small: operations on one item, `Query` and `Scan`. The three look alike in the code, and the difference is in the bill. This lesson shows what each one reads, and the limits that split your answer without warning.

## Use Cases

- Choose the correct operation for each search.
- Find an expensive `Scan` hidden in the code.
- Read or write many items at once.

## Deep Dive

I ran everything in *DynamoDB Local*, with a table of 5,050 items.

### The three groups

| Group | You need | Cost |
|---|---|---|
| `Get`, `Put`, `Update`, `Delete` | the complete key | one item |
| `Query` | the `PK` | what it reads in that partition |
| `Scan` | nothing | **the entire table** |

| Search | Units |
|---|---|
| `Get` | 0.5 |
| `Query`, 10 items | 1.5 |
| `Query`, 101 items | 12 |
| `Scan` for one item | **586.5** |

The last one found 1 item. And 4 of its 5 pages came empty.

### Each response has at most 1 MB

It is valid for `Query` and `Scan`, and is counted **before** the filter. Without treating this, you receive a part of the data and no error:

```javascript
import { paginateQuery } from "@aws-sdk/lib-dynamodb"

const items = []
for await (const page of paginateQuery({ client: db }, {
  TableName: "app",
  KeyConditionExpression: "PK = :user",
  ExpressionAttributeValues: { ":user": "USER#1" }
})) items.push(...page.Items)
```

### Many at once

| Operation | Limit | If one fails |
|---|---|---|
| `BatchGet` | 100 items | returns the others |
| `BatchWrite` | 25 items | **saves the others** |
| `TransactGet`, `TransactWrite` | 100 items | none, and costs double |

`BatchWrite` does not accept conditions nor `Update`, and refuses two operations on the same item. And it can answer "ok" with work missing: look at `UnprocessedItems`, and send those again, with a growing wait.

### PartiQL: SQL that deceives

DynamoDB accepts something like SQL:

```sql
SELECT * FROM app WHERE "status" = 'OPEN'
```

It looks like an indexed search, but without the `PK` it is a `Scan` of the entire table. And, as in SQL, gluing the text of the user is dangerous: with `x' OR PK='X`, my search returned items that it should not. Use parameters (`?`).

You can prohibit it: a policy of IAM with `dynamodb:FullTableScan` denies this type.

### When `Scan` is right

- A small table, of configuration.
- An export or a migration, once. For the entire table, the export to S3 costs less and does not consume capacity.

In parallel, with `Segment` and `TotalSegments`, 8 parts took 1.7 seconds against 2.8 of one. In the cloud, control the speed: it competes with your users.

## Trade-offs

- **Find the `Scan`s in the code review.** With little data they are fast, and nobody notices.
- **Ask for the units** (`ReturnConsumedCapacity: "TOTAL"`) in the tests, and compare.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 4, "The API", p. 62-76](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Working with Items: GetItem, PutItem, UpdateItem, DeleteItem](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/WorkingWithItems.html) — doc
- [AWS Documentation — Query API Reference (KeyConditionExpression)](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Query.html) — doc
- [AWS Documentation — Scan API Reference](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Scan.html) — doc
- [AWS Documentation — Batch Operations and Transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) — doc
- [AWS Documentation — PartiQL for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ql-reference.html) — doc
- [AWS Documentation — Best Practices for Querying and Scanning Data](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-query-scan.html) — doc
