---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Four resources that appear in almost every real project: receive a notice of each change, delete old data by itself, choose the strength of the reading, and understand a busy partition. The one that most deceives is the second: an expired item can continue appearing in searches **for days**.

## Use Cases

- Send an e-mail when an order is created.
- Expire sessions and codes.
- Decide between strong and eventual reading.

## Deep Dive

I ran the examples in *DynamoDB Local*. What only exists in the cloud comes from the AWS documentation.

### Streams: a notice of each change

```mermaid
flowchart LR
    A["Application"] -->|"writes"| T["Table"]
    T -->|"each change, in order"| S["Stream<br/>24 hours"]
    S --> L["Lambda"]
    L --> E["Send e-mail, update<br/>search, invalidate cache"]
```

I created an item, changed it, repeated the same change, and deleted it:

| I did | Event |
|---|---|
| Create | `INSERT` |
| Change from 1 to 2 | `MODIFY`, with the old and the new value |
| Save 2 again | **none** |
| Delete | `REMOVE` |

The changes of the same item arrive in order. Two cautions:

- The Lambda **can receive the same notice twice**. It needs to be able to repeat without harm: before sending the e-mail, record that it was sent.
- If a notice always fails, it blocks the following ones. Configure a limit of attempts, and a queue for the failed ones.

It is the correct way to do two things: if the application saves and *then* sends the e-mail, it can fall between the two.

### TTL: delete by itself

Choose a field, and put in it the date of expiry, in **seconds**:

```javascript
const session = {
  PK: "SESSION#abc", SK: "SESSION",
  ttl: Math.floor(Date.now() / 1000) + 3600
}
```

It is free. But the documentation says "within a few days", and not at the time. Meanwhile, the item appears. **Verify when reading**:

```javascript
const { Items } = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :pk",
  FilterExpression: "#ttl > :now",
  ExpressionAttributeNames: { "#ttl": "ttl" },
  ExpressionAttributeValues: { ":pk": "SESSION#abc", ":now": Math.floor(Date.now() / 1000) }
}))
```

Two silent errors: `Date.now()` without dividing by 1000 gives a date thousands of years ahead, and the item **never expires**; and a date saved as text is ignored.

### Strong or eventual reading

DynamoDB keeps three copies. The common reading can go to one that is still behind.

| | Eventual (the default) | Strong (`ConsistentRead: true`) |
|---|---|---|
| Sees the last write | almost always | always |
| Price (item of up to 4 KB) | 0.5 | 1 |
| In a global index | the only one | error |

Use the strong when you decide something with the value. But, to prevent an error of concurrency, it is not enough: use `ConditionExpression`.

### Busy partition

Each key has a ceiling of 1,000 writes and 3,000 readings per second. DynamoDB separates by itself the very used items, but a single item does not pass this.

To count views of a viral video, divide the counter: write in `VIDEO#1#0` to `VIDEO#1#9`, at random, and add the ten when reading.

## Trade-offs

- **The stream keeps 24 hours.** If the Lambda stays stopped longer, the notices are lost.
- **A deletion by TTL also goes to the stream,** marked as made by the service: it serves to archive in S3.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 3, "Advanced Concepts", p. 45-61](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Change Data Capture for DynamoDB Streams](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Streams.html) — doc
- [AWS Documentation — DynamoDB Streams and AWS Lambda Triggers](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Streams.Lambda.html) — doc
- [AWS Documentation — Using Time to Live (TTL) in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html) — doc
- [AWS Documentation — Partitions and Data Distribution](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.Partitions.html) — doc
- [AWS Documentation — DynamoDB Read Consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html) — doc
- [AWS Documentation — Global Tables: Consistency Modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/V2globaltables_HowItWorks.html#V2globaltables_HowItWorks.consistency-modes) — doc
