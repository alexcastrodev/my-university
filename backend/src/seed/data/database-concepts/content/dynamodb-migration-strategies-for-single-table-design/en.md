---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The application changed, and needs a new search. In DynamoDB, this may mean going through all the items. In my test, a migration done in the wrong way deleted 18 of the 410 changes that the users made meanwhile. This lesson shows when a migration is necessary, and how to do it without stopping.

## Use Cases

- Add a new search to a table in production.
- Add a new type of item.
- Change the format of data that already exists.

## Deep Dive

I ran everything in *DynamoDB Local*, with 5,000 items.

### Do I need to migrate?

```mermaid
flowchart TD
    A{"Does the new search use<br/>a key that already exists?"} -->|yes| B["Only code"]
    A -->|no| C{"Does the field already exist<br/>in the items?"}
    C -->|yes| D["Create the index"]
    C -->|no| E["Create the index, write in the new ones,<br/>and fill in the old ones"]
```

Only the last one asks you to touch the old items. A new optional field does not need it: treat its absence when reading (`post.likes ?? 0`).

### Create an index

It can be created with the table working. If the items already have the field, DynamoDB fills it in by itself: I created one by `email`, and the old items appeared. One at a time: asking for two gave an error.

While it does not become `ACTIVE`, do not use it.

### Fill in the old items

In this order:

1. The application starts writing the new fields in the new items.
2. The script fills in the old ones.
3. The application starts reading by the new index.

If you invert 1 and 2, the items created between the two are left out.

```javascript
import { paginateScan } from "@aws-sdk/lib-dynamodb"

for await (const page of paginateScan({ client: db }, {
  TableName: "app",
  FilterExpression: "#type = :post AND attribute_not_exists(GSI1PK)",
  ExpressionAttributeNames: { "#type": "Type" },
  ExpressionAttributeValues: { ":post": "Post" }
})) {
  for (const post of page.Items) {
    await db.send(new UpdateCommand({
      TableName: "app",
      Key: { PK: post.PK, SK: post.SK },
      UpdateExpression: "SET GSI1PK = :pk, GSI1SK = :sk",
      ConditionExpression: "attribute_exists(PK)",
      ExpressionAttributeValues: { ":pk": `AUTHOR#${post.author}`, ":sk": post.createdAt }
    }))
  }
}
```

`attribute_not_exists(GSI1PK)` lets you stop and start again. `attribute_exists(PK)` prevents recreating an item that was deleted in the meantime.

### The error that deletes data

With the application changing items at the same time, I compared two ways of saving:

| The script uses | Changes made | Changes kept |
|---|---|---|
| `Put` of the entire item | 410 | **392** |
| `Update` only of the new fields | 408 | 408 |

With `Put`, the script reads, someone changes, and the script saves the old copy on top. Always use `Update`.

### Go faster, without disturbing

Divide the reading with `Segment` and `TotalSegments`: 8 parts took 1.7 seconds, against 2.8 of one. In the cloud, limit the speed of the script, and look at the alarms of the table.

It also has a cost: the script reads the entire table, and pays for each write, and again in the index. Calculate before.

### Change the key of the table

It is not possible in place. Create another table, and:

1. Turn on the stream of the old one, with a Lambda that copies each change to the new.
2. Copy the existing data, without overwriting what the Lambda already saved.
3. Compare the counts, and samples.
4. Pass the readings, and then the writes.

### Before starting

Turn on *Point-in-time recovery*: it returns the table to any second of the last 35 days, in a new table.

## Trade-offs

- **SQL does this in one line.** If you migrate every month, the design or the choice of the database needs to be reviewed.
- **Test with a copy.** An error in the script passes through millions of items in minutes.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 15, "Strategies for Migrations", p. 254-268](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Managing Global Secondary Indexes in DynamoDB (online index creation, backfilling phases)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.OnlineOps.html) — doc
- [AWS Documentation — Detecting and Correcting Index Key Violations in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.OnlineOps.ViolationDetection.html) — doc
- [AWS Documentation — Importing Amazon S3 Data into a New DynamoDB Table](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/S3DataImport.HowItWorks.html) — doc
- [AWS Documentation — Working with Scans (Parallel Scan, TotalSegments/Segment)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Scan.html#Scan.ParallelScan) — doc
- [AWS Documentation — Capturing Table Activity with DynamoDB Streams](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Streams.html) — doc
