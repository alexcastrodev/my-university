---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Everything in DynamoDB depends on two fields: the partition key, which says **where** the item is, and the sort key, which says **in what order**. This lesson explains the two, the two types of index, and the limits that appear when one key receives too much.

## Use Cases

- Choose the key of a new table.
- Know which index to use.
- Understand an error of limit (`Throttling`) with the table half empty.

## Deep Dive

I ran the examples in *DynamoDB Local*.

### The names

| Name | In SQL it would be |
|---|---|
| Table | table |
| Item | row, but each one may have different fields |
| Attribute | column |
| Primary key | primary key: identifies one item |
| Item collection | the items with the same partition key |

### The two types of key

| | Simple | Composite |
|---|---|---|
| Fields | `PK` | `PK` and `SK` |
| Searches | one item at a time | one item, or several of the same `PK`, in order |
| Good for | session, cache | almost everything else |

The pair `PK` and `SK` cannot repeat: saving again with the same pair **replaces** the item, without warning.

### Where the item stays

DynamoDB calculates a number (*hash*) from the partition key, and it decides the physical place. Similar names go to different places. The drawing below is an illustration of the idea, not the real calculation:

```viz
type: formula
capacity = 4
slot = (capacity - 1) & spread(hash(item))
---
ACTOR#Tom Hanks
ACTOR#Natalie Portman
ACTOR#Julia Roberts
ACTOR#Meryl Streep
ACTOR#Tim Allen
ACTOR#Keanu Reeves
```

Therefore the search needs the exact `PK`: "all the actors whose name begins with Tom" is not possible by it. In the `SK`, it is.

### Limits of a partition

| | Per second |
|---|---|
| Writes of up to 1 KB | 1,000 |
| Readings of up to 4 KB, strong | 3,000 |

The table grows without limit, but one key does not. If all the writes go to `PK = "TODAY"`, they stop at 1,000, no matter how much you pay. It is the *hot partition*. Choose a `PK` with many values and well distributed traffic: user, order, device.

### The two indexes

| | Global (GSI) | Local (LSI) |
|---|---|---|
| Keys | any | same `PK`, another `SK` |
| When to create | at any time | **only with the table** |
| Strong reading | error | accepted |
| Limit | | 10 GB per partition key |
| Per table | 20 | 5 |

Use the global. The local cannot be removed afterwards, and its limit of 10 GB stops the writes of a large customer.

The index only has the items that contain its keys, and accepts repeated values. If it cannot keep up with the writes, it is the **table** that starts refusing: give the index the same care with a hot key.

### Projection

An index copies the fields that you choose: `KEYS_ONLY`, `INCLUDE` or `ALL`. Less copy, less cost. But if you need another field, it is one more reading in the table.

## Trade-offs

- **The key of the table does not change.** To exchange it, it is a new table and a copy of the data.
- **Item size:** the limit is 400 KB, with the names of the fields. Keep files in S3, and the address here.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 2, "Core Concepts in DynamoDB", p. 40-50](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — DynamoDB Core Components (tables, items, attributes, primary keys, secondary indexes)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html) — doc
- [AWS Documentation — Partitions and Data Distribution](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.Partitions.html) — doc
- [AWS Documentation — Improving Data Access with Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/SecondaryIndexes.html) — doc
- [AWS Documentation — Service, Account, and Table Quotas in DynamoDB (400KB item limit, 10GB item collection limit)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotasHowItWorks.html) — doc
- [AWS Documentation — Designing Partition Keys to Distribute Your Workload Evenly](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html) — doc
- [AWS Documentation — Query API Reference (KeyConditionExpression)](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Query.html) — doc
