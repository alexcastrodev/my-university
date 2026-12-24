---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

DynamoDB only orders by the sort key, and it orders text byte by byte. For it, `"10"` comes before `"9"`, and `"Zé"` before `"ana"`. This lesson shows the wrong orders that I obtained, and how to write keys that order well.

## Use Cases

- Show the most recent first.
- Order by number, by date or by name.
- Generate identifiers that already come in order.

## Deep Dive

I ran everything in *DynamoDB Local*.

### There is no `ORDER BY`

The order is that of the sort key, from smallest to largest. For the reverse, `ScanIndexForward: false`:

```javascript
const last = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :user AND begins_with(SK, :order)",
  ExpressionAttributeValues: { ":user": "USER#1", ":order": "ORDER#" },
  ScanIndexForward: false,
  Limit: 10
}))
```

To order by another field, create an index with it in the sort key.

### Four orders that go wrong

| I saved | It returned | Correct |
|---|---|---|
| `"9" "10" "100" "2"` | 10, 100, 2, 9 | zeros on the left: `0009` |
| `2026-12-1`, `2026-2-10` | December before February | always two digits: `2026-02-10` |
| `ana Bia Zé élio carlos` | Bia, Zé, ana, carlos, élio | keep a copy without accents, in lowercase |
| `10:00-03:00`, `11:00Z` | the first came before, but it is 13:00Z | always in UTC |

A key of type **number** orders correctly without zeros. The zeros are only necessary when the number is in the middle of a text, such as `ISSUE#0042`. Choose the width with room to spare: when it runs out, the order breaks again.

### Dates

Use `new Date().toISOString()`: always UTC, and always with the same number of digits. It is readable, and orders well.

### Two at the same instant

If two orders have the same `PK` and the same date in the `SK`, the second **replaces** the first, without an error. Add an identifier: `ORDER#2026-12-24T10:00:00.000Z#77`.

Or use an identifier that already contains the time, such as UUID v7 or ULID. They order by creation, and do not repeat. The common UUID (v4) is random: it does not order.

### A field that changes

`updatedAt` or `score` cannot be in the key of the table: changing it gives an error (`This attribute is part of the key`). Put it in an **index**: there DynamoDB moves the item for you.

### The parent first, or last

In the same partition, the parent and the children need to be on the correct side:

| SK | You ask for | It comes |
|---|---|---|
| `#META`, `USER#ana`, `USER#bia` | in order | the organization, and then the users |
| `CUSTOMER`, then `ORDER#...` | in order | the customer, and the **oldest** orders |

For the customer with the **most recent** ones, the parent needs to come after the children: use `ORDER#...` and `PROFILE`, and read in reverse. As `P` comes after `O`, the profile is the first.

## Trade-offs

- **Ranking of the entire system** needs a single partition in the index, which has a limit of traffic. For very active games, use Redis.
- **The user wants to order by any column?** Bring everything to the memory, if it is little, or use SQL.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 14, "Strategies for sorting", p. 234-252](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Query (API Reference), ScanIndexForward and sort-order semantics](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Query.html) — doc
- [AWS Documentation — Best Practices for Using Sort Keys to Organize Data](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-sort-keys.html) — doc
- [AWS Database Blog — Effective data sorting with Amazon DynamoDB](https://aws.amazon.com/blogs/database/effective-data-sorting-with-amazon-dynamodb/) — doc
- [AWS Documentation — Key Condition Expressions for the Query Operation](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.KeyConditionExpressions.html) — doc
- [Segment — ksuid: K-Sortable Globally Unique IDs](https://github.com/segmentio/ksuid) — doc
- [ULID Specification — Universally Unique Lexicographically Sortable Identifier](https://github.com/ulid/spec) — doc
