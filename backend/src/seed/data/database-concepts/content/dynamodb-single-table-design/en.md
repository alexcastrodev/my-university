---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In DynamoDB, users and orders can stay in the same table. It seems wrong for those who come from SQL, but it has a reason: a single search brings the user with their orders. This lesson shows when this is worth it, and when separate tables are better.

## Use Cases

- Understand a table with fields named `PK` and `SK`.
- Decide between one table and several.
- Load a screen with one request instead of two.

## Deep Dive

### The reason

DynamoDB does not have `JOIN`. With separate tables, you search the user, wait, and search the orders. Two trips to the network, one after the other.

If the two have the same partition key, they are together, and come in one trip:

```mermaid
flowchart LR
    A["Application"] -->|"one search: PK = USER#1"| P
    subgraph P["Partition USER#1"]
        U["PROFILE"]
        O1["ORDER#2026-12-20"]
        O2["ORDER#2026-12-24"]
    end
```

```javascript
const { Items } = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :user",
  ExpressionAttributeValues: { ":user": "USER#1" }
}))

const user = Items.find(i => i.Type === "User")
const orders = Items.filter(i => i.Type === "Order")
```

In my test, it brought the user and 100 orders, 101 items, for 12 units.

### Why the names `PK` and `SK`

The same column keeps `USER#1` and `ORDER#77`, so it cannot be called `userId`. The prefix (`USER#`) prevents the user 1 from being confused with the order 1. And a field `Type` says what each item is.

### The gain is only this

One table serves for things **read together**. If your screens never ask for the user and their orders at the same time, being together does not bring anything.

It is not cheaper by itself: you pay for what you read, and not per table.

### When to separate

| One table | Several tables |
|---|---|
| The same screen needs the two | Each screen uses one |
| The accesses are well known | The project is starting, and changes every week |
| Each millisecond matters | The team is learning |
| | Each thing has a different owner, backup or TTL |

AWS itself says that both ways are valid. A common middle path: one table per service, with what is read together, and never a table for the entire company.

### The costs of joining

- **Reading the table by eye is difficult.** See `dynamodb-modeling-to-implementation-practical-rules`.
- **Reports** need to separate the types when exporting.
- **Permissions, backup and alarms** are of the entire table.
- **Streams** deliver the changes of all the types: filter by the prefix of the key in the Lambda.

### The worst of the two

Several tables, with the application doing the "join" by hand: search 20 orders, and then 20 customers, one at a time. If this is what you need, use `BatchGet` (up to 100 items per request), copy the name of the customer to the order, or use SQL.

## Trade-offs

- **It is possible to start separate and join later,** but it requires rewriting the data.
- **An index per type** is easier to understand than one overloaded with everything. There are 20 per table, by default.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 8, "The What, Why, and When of Single-Table Design in DynamoDB", p. 150-169](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Best Practices for Designing and Using Partition Keys Effectively](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html) — doc
- [AWS Documentation — Single-Table vs. Multi-Table Design in DynamoDB](https://docs.aws.amazon.com/prescriptive-guidance/latest/dynamodb-data-modeling/single-table-vs-multi-table.html) — doc
- [AWS Documentation — Best Practices for Managing Many-to-Many Relationships (adjacency list / item collections)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-adjacency-graphs.html) — doc
- [AWS Documentation — Querying Tables and Indexes (the Query API operation)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.html) — doc
- [AWS Documentation — Exporting DynamoDB Table Data to Amazon S3](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/S3DataExport.HowItWorks.html) — doc
- [AWS Documentation — PartiQL for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ql-reference.html) — doc
