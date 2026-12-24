---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

The design of the keys is ready. Now comes the code, and it is in it that the errors happen: DynamoDB accepts almost everything without complaining. This lesson gives six rules that avoid the most common ones, with the error that each one prevents.

## Use Cases

- Write the layer of access to DynamoDB.
- Review the code of another person.
- Understand why an item disappeared from an index.

## Deep Dive

I ran the examples in *DynamoDB Local*.

### 1. The keys exist in a single place

```javascript
const orderKey = (userId, date, id) => ({ PK: `USER#${userId}`, SK: `ORDER#${date}#${id}` })

const toItem = o => ({
  ...orderKey(o.userId, o.date, o.id),
  ...(o.status === "OPEN" && { GSI1PK: "OPEN", GSI1SK: `${o.date}#${o.id}` }),
  Type: "Order",
  id: o.id, userId: o.userId, date: o.date, total: o.total, status: o.status
})

const toOrder = ({ PK, SK, GSI1PK, GSI1SK, Type, ...order }) => order
```

The rest of the application receives an order, and never sees `PK`. If you mount `USER#1` by hand in five places, one day someone writes `User#1`, and the search returns empty, without an error.

### 2. Keep the fields besides the key

`userId` and `date` are in the key **and** in their own fields. Do not take the value from inside the key with `split("#")`: the day the format changes, this breaks.

### 3. Each index has its own fields

Do not use `SK` as the key of two indexes. The day one changes, the other breaks together. Use `GSI1PK` and `GSI1SK` for the first, `GSI2PK` for the second.

### 4. Every item has a `Type`

It costs a few bytes, and serves to separate the types in a report, in a migration and in the console.

### 5. Say if the item needs to exist

| Operation | Surprise |
|---|---|
| `Put` on an item that exists | **replaces everything**: the fields that you did not send disappear |
| `Update` on an item that does not exist | **creates** one, incomplete |
| `Delete` on an item that does not exist | says that it worked |

The solution is a condition:

```javascript
await db.send(new UpdateCommand({
  TableName: "app",
  Key: orderKey("1", "2026-12-24", "77"),
  UpdateExpression: "SET #status = :done REMOVE GSI1PK, GSI1SK",
  ConditionExpression: "attribute_exists(PK)",
  ExpressionAttributeNames: { "#status": "status" },
  ExpressionAttributeValues: { ":done": "DONE" }
}))
```

Without `attribute_exists`, updating an order with a wrong number creates a ghost order, only with the `status`.

Note the `REMOVE`: it takes the order out of the index of open ones. Leaving the field empty does not work: `""` and `null` in the key of an index give an error.

### 6. One test per search

Run *DynamoDB Local* in the tests, and verify the units too:

```bash
docker run -p 127.0.0.1:8000:8000 amazon/dynamodb-local
```

A search that goes from 1 to 50 units in a change shows up in the review, and not in the bill.

### And the short names?

The name of each field counts in the size of **each item**. Forty fields of 28 letters consumed 2 write units instead of 1. It is only worth it in very large tables: `status` is better than `s` for those who read.

## Trade-offs

- **`status`, `name`, `date` and other 500 words are reserved,** and give an error in expressions. Use the alias with `#`, always.
- **Libraries** such as ElectroDB (JavaScript) or the *Enhanced Client* (Java) do rules 1 to 4 for you.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 9, "From modeling to implementation", p. 164-173](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — CreateTable API Reference (BillingMode, KeySchema, GlobalSecondaryIndexes)](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_CreateTable.html) — doc
- [AWS Documentation — Read/Write Capacity Mode (Provisioned vs. On-Demand)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadWriteCapacityMode.html) — doc
- [AWS Documentation — Best Practices for Using Secondary Indexes in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-indexes.html) — doc
- [AWS Documentation — DynamoDB Enhanced Client (AWS SDK for Java 2.x)](https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/dynamodb-enhanced-client.html) — doc
- [AWS Documentation — Exporting DynamoDB Table Data to Amazon S3](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/S3DataExport.HowItWorks.html) — doc
