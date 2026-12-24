---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Many texts and books about DynamoDB are from 2020, and some advice is no longer true. This lesson gathers what changed until December of 2026, and what each novelty lets you stop doing.

## Use Cases

- Read an old article about DynamoDB without following dead advice.
- Review a table created years ago.
- Know if you still need another service next to it.

## Deep Dive

This lesson comes from the AWS documentation. I tested the first novelty in *DynamoDB Local*; the others only exist in the cloud.

### Keys with several fields in the index (November 2025)

Before, to search by region **and** state, you created a field with the two glued: `EU#OPEN`. Now an index accepts up to four fields in the partition key, and four in the sort key.

In my test, two rules appeared as errors:

- All the fields of the partition key are required in the search.
- Those of the sort key go from left to right: you cannot skip one.

The key of the **table** continues with one field each. See `dynamodb-filtering-strategies-sparse-indexes-composite-sort-keys`.

### Search by meaning (August 2026)

A table can have a vector index, for similar texts or images. Before, it was necessary to copy the data to another service.

```javascript
const result = await db.send(new SearchVectorsCommand({
  TableName: "products",
  IndexName: "byMeaning",
  SearchVector: vector,
  TopK: 5,
  SearchConditionExpression: "category = :c",
  ExpressionAttributeValues: { ":c": "shoes" }
}))
```

- It needs the *on-demand* mode.
- The index updates with a small delay.
- Up to 4,096 dimensions, 5 indexes per table and 100 results per search.
- The configuration of the index cannot be changed: create another.

### The same data in several regions, without delay (June 2025)

Global tables copy the data between regions. Before, always with a delay of around one second. Now there is the option of strong consistency (MRSC): a write is only confirmed when another region has it.

| | Common | Strong (MRSC) |
|---|---|---|
| Reading in another region | may come late | the most recent |
| Regions | those you want | **exactly three**, close to each other |
| Transactions and TTL | yes | **no** |
| Writing | fast | slower: goes to another region |

Since December of 2026, a table that already has data can be converted. Before, it needed to be empty.

### Cheaper

- *On-demand* fell by half in November 2024, and today it is the recommended mode. The advice "use provisioned, because on-demand is seven times more expensive" is old.
- The *Standard-IA* class (2021) charges less for storage and more for access. It serves for tables in which storage is the largest part of the bill.

### Less code of yours

| Before | Now |
|---|---|
| Streams and a Lambda to copy to Redshift or OpenSearch | ready integration, *zero-ETL* |
| A role in each account to share a table | a policy on the table itself (2024) |
| At most 25 items in a transaction | 100 (2022) |
| Reading again to know why a condition failed | `ReturnValuesOnConditionCheckFailure` returns the item |

### What did not change

The limit of 400 KB per item, 1 MB per page, 1,000 writes per second in a partition, and the main rule: know the searches before creating the table.

## Trade-offs

- **New does not mean necessary.** An old table with glued fields works, and there is no reason to redo it.
- **Check your region** and your SDK version before counting on a novelty.

## Documentation Links

- [AWS Documentation — DynamoDB table classes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.TableClasses.html) — doc
- [AWS What's New — Amazon DynamoDB Standard-Infrequent Access table class (Dec 2021)](https://aws.amazon.com/about-aws/whats-new/2021/12/amazon-dynamodb-standard-infrequent-access-table-class/) — doc
- [AWS Documentation — Using resource-based policies for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/access-control-resource-based.html) — doc
- [AWS What's New — Amazon DynamoDB now supports resource-based policies (Mar 2024)](https://aws.amazon.com/about-aws/whats-new/2024/03/amazon-dynamodb-resource-based-policies/) — doc
- [AWS What's New — General availability of Amazon DynamoDB zero-ETL integration with Amazon Redshift (Oct 2024)](https://aws.amazon.com/about-aws/whats-new/2024/10/amazon-dynamodb-zero-etl-integration-redshift/) — doc
- [AWS What's New — Amazon DynamoDB zero-ETL integration with Amazon OpenSearch Service (Nov 2023)](https://aws.amazon.com/about-aws/whats-new/2023/11/amazon-dynamodb-zero-etl-integration-amazon-opensearch-service) — doc
- [AWS Documentation — Global tables: multi-active, multi-Region replication](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GlobalTables.html) — doc
- [AWS What's New — Amazon DynamoDB global tables with multi-Region strong consistency generally available (Jun 2025)](https://aws.amazon.com/about-aws/whats-new/2025/06/amazon-dynamo-db-global-tables-multi-region-strong-consistency-generally-available/) — doc
