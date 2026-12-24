---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Three things that SQL gives ready, and that in DynamoDB you do: a unique e-mail, a number in sequence, and pages. In my test, a counter done in the most obvious way received 100 increments and finished at **1**. This lesson shows the correct way of each one.

## Use Cases

- Prevent two accounts with the same e-mail.
- Number orders: 1, 2, 3.
- Do a list with "load more".

## Deep Dive

I ran everything in *DynamoDB Local*.

### A unique e-mail

DynamoDB only guarantees uniqueness in the key. An index **does not**: it accepts repeated values. For the user and the e-mail, use two items, in a transaction:

```javascript
await db.send(new TransactWriteCommand({
  TransactItems: [
    { Put: {
        TableName: "app",
        Item: { PK: "U#ana", SK: "U", email: "ana@example.com" },
        ConditionExpression: "attribute_not_exists(PK)"
    } },
    { Put: {
        TableName: "app",
        Item: { PK: "EMAIL#ana@example.com", SK: "E" },
        ConditionExpression: "attribute_not_exists(PK)"
    } }
  ]
}))
```

I tried to create "bia" with the same e-mail: `TransactionCanceledException`, with the reason `[None, ConditionalCheckFailed]`. The second item failed, and therefore the first was not created either.

To change the e-mail, three operations in the same transaction: delete the old marker, create the new one, update the user. Convert the e-mail to lowercase first.

### Numbers in sequence

Reading, adding 1 and saving loses increments. With 100 at the same time:

| | Final value |
|---|---|
| Read, add and save | **1** |
| `ADD`, in a single operation | **100** |

```javascript
const { Attributes } = await db.send(new UpdateCommand({
  TableName: "app",
  Key: { PK: "REPO#1", SK: "COUNTER" },
  UpdateExpression: "ADD issues :one",
  ExpressionAttributeValues: { ":one": 1 },
  ReturnValues: "UPDATED_NEW"
}))
```

`Attributes.issues` is the new number, only yours. Then create the item with it.

Two cautions. If the second step fails, a number is missing: do not use it for invoices, which cannot skip. And all the increments go to a single item, up to 1,000 per second.

Do you really need a sequence? A UUID v7 orders by creation, and does not need a counter.

### Do not sell more than there is

The same idea, with a condition:

```javascript
await db.send(new UpdateCommand({
  TableName: "app",
  Key: { PK: "PRODUCT#1", SK: "STOCK" },
  UpdateExpression: "ADD quantity :minus",
  ConditionExpression: "quantity > :zero",
  ExpressionAttributeValues: { ":minus": -1, ":zero": 0 }
}))
```

Fifty purchases at the same time, for 10 units: 10 worked, 40 were refused, and the stock ended at 0.

### Pages

```javascript
const page = async cursor => {
  const r = await db.send(new QueryCommand({
    TableName: "app",
    KeyConditionExpression: "PK = :user",
    ExpressionAttributeValues: { ":user": "USER#1" },
    Limit: 20,
    ExclusiveStartKey: cursor
  }))
  return { items: r.Items, next: r.LastEvaluatedKey }
}
```

- Pass `next` to the following request. When it does not come, it is over.
- **Do not trust an empty page.** With 20 items in pages of 10, came 10, 10 and **0**. And with a filter, an empty page can come in the middle.
- There is no "go to page 7", nor the total: it would be necessary to read everything.
- Do not send `next` directly to the browser: it contains your keys, and the user could change it. Sign it, or verify that the `PK` belongs to them.

Even without `Limit`, each response has at most 1 MB: who forgets `LastEvaluatedKey` loses data in silence.

## Trade-offs

- **A transaction costs double** in units, and accepts up to 100 items.
- **A lot of uniqueness and sequences?** It is a sign that SQL would be simpler.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 16, "Additional Strategies", p. 269-278](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Amazon DynamoDB Transactions: How it Works (TransactWriteItems)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) — doc
- [AWS What's New — Amazon DynamoDB now supports up to 100 actions per transaction (Sept 2022)](https://aws.amazon.com/about-aws/whats-new/2022/09/amazon-dynamodb-supports-100-actions-per-transaction) — doc
- [AWS Documentation — Paginating Table Query Results in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.Pagination.html) — doc
- [AWS Documentation — Update Expressions (SET, REMOVE, ADD, DELETE)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html) — doc
- [AWS Code Library — Use Atomic Counter Operations in DynamoDB with an AWS SDK](https://docs.aws.amazon.com/code-library/latest/ug/dynamodb_example_dynamodb_Scenario_AtomicCounterOperations_section.html) — doc
