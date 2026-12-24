---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

DynamoDB is the NoSQL database of AWS. You do not take care of a server: you create a table, and pay for what you read and write. In exchange, it only searches quickly by the key. This lesson shows what it does well, how much a search costs, and when to choose another.

## Use Cases

- Choose the database of a new application on AWS.
- Understand why your table is expensive.
- Decide between DynamoDB and PostgreSQL.

## Deep Dive

I ran the examples with *DynamoDB Local*, the free version for your machine. It returns how many units each operation consumes.

### The key

Each item has a **partition key** (`PK`), which decides where it is kept, and may have a **sort key** (`SK`), which orders the items of the same partition.

| PK | SK | Other fields |
|---|---|---|
| `USER#1` | `PROFILE` | name |
| `USER#1` | `ORDER#2026-12-24` | total, status |

```javascript
import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb"

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}))

const lastOrders = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :user AND begins_with(SK, :order)",
  ExpressionAttributeValues: { ":user": "USER#1", ":order": "ORDER#" },
  ScanIndexForward: false,
  Limit: 10
}))
```

It is the only search that is always fast: say the partition, and take a piece of it in order.

### How much each search costs

You pay per unit of reading: 4 KB with strong consistency, or 8 KB without. The table had 5,050 items, 50 users with 100 orders of almost 1 KB:

| Search | Found | Units |
|---|---|---|
| One item, by the key | 1 | 0.5 |
| The 10 last orders of a user | 10 | 1.5 |
| Everything about a user | 101 | 12 |
| The open orders, reading the table (`Scan`) | 100 | **586.5** |
| The same, with an index | 100 | 12 |

The `Scan` reads, and charges, the entire table. With 100 times more data, it will cost 100 times more. The others continue with the same price.

### What you do not have

- Joins (`JOIN`), sums or averages.
- A search by a field that is not in the key or in an index: I tried without the `PK`, and it gave an error.
- Validation of the fields: only the keys have a type.

### When to choose

| Choose DynamoDB | Choose PostgreSQL |
|---|---|
| You know the searches, and they are few | The searches are still changing |
| Access by user, by session, by device | Reports, sums, filters by any field |
| Traffic that varies a lot, or Lambda functions | A team that already knows SQL |
| You do not want to take care of a database | You need to run outside AWS |

In doubt, PostgreSQL. It accepts new searches without redoing the data, and serves most applications.

### How to pay

*On-demand* charges per request, and is the recommended one to start. *Provisioned* reserves a capacity per second: it is cheaper with constant traffic, and refuses requests when you exceed it.

## Trade-offs

- **It is only on AWS.** The API does not exist in another provider. Leaving means rewriting the access to the data.
- **Protection against a large bill:** define a maximum throughput on the table, and an alarm of cost.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 1, "What is DynamoDB?", p. 11-33](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — What Is Amazon DynamoDB?](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html) — doc
- [AWS Documentation — DynamoDB Throughput Capacity: On-Demand vs. Provisioned Mode](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ProvisionedThroughput.html) — doc
- [AWS What's New — Amazon DynamoDB Reduces Prices for On-Demand Throughput and Global Tables (Nov 2024)](https://aws.amazon.com/about-aws/whats-new/2024/11/amazon-dynamo-db-reduces-prices-on-demand-throughput-global-tables/) — doc
- [AWS Documentation — Amazon Keyspaces (for Apache Cassandra)](https://docs.aws.amazon.com/keyspaces/latest/devguide/what-is-keyspaces.html) — doc
- [AWS Documentation — Best Practices for Designing and Architecting with DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/best-practices.html) — doc
