---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

This lesson joins the previous ones in a real design: a site like GitHub, with repositories, issues, stars and organizations. We go from the list of searches to the keys, and see why one single index serves four different things.

## Use Cases

- See a complete design before doing yours.
- Learn to reuse one index for several types.
- Practice reading a table of keys.

## Deep Dive

The design is based on the GitHub example of *The DynamoDB Book*, by Alex DeBrie, simplified.

### The searches

| # | Search |
|---|---|
| 1 | A repository, with its most recent issues |
| 2 | An issue, by its number |
| 3 | Who gave a star to a repository |
| 4 | The repositories of a person or organization, by update |
| 5 | The members of an organization |
| 6 | The organizations of a person |

### The keys of the table

| Item | PK | SK |
|---|---|---|
| Repository | `REPO#ana#shop` | `REPO` |
| Issue | `REPO#ana#shop` | `ISSUE#0042` |
| Star | `REPO#ana#shop` | `STAR#bia` |
| User or organization | `ACCOUNT#acme` | `ACCOUNT` |
| Member | `ACCOUNT#acme` | `MEMBER#bia` |

Test each search:

- **Search 1:** `PK = REPO#ana#shop`, `SK <= REPO`, in reverse order. As `REPO` comes after `ISSUE`, the repository comes first, and then the issues from the newest to the oldest. The stars (`STAR`) come after `REPO`, and stay outside.
- **Search 2:** it is the exact key. The zeros on the left keep the order: `0042` before `0100`.
- **Search 3:** `begins_with(SK, "STAR#")`.
- **Search 5:** `begins_with(SK, "MEMBER#")`.

```javascript
const { Items } = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :repo AND SK <= :last",
  ExpressionAttributeValues: { ":repo": "REPO#ana#shop", ":last": "REPO" },
  ScanIndexForward: false,
  Limit: 21
}))
```

One request: the repository and 20 issues.

### One index, two uses

Searches 4 and 6 are missing. A single index solves both, because each type of item fills in the fields with something different:

| Item | GSI1PK | GSI1SK |
|---|---|---|
| Repository | `ACCOUNT#ana` | `REPO#2026-12-24T10:00:00Z` |
| Member | `USER#bia` | `ORG#acme` |

It is called *overloading* an index. The update date can be here because the key of an **index** can change; in the table, it could not.

### Details that make the difference

- **Number of the issue:** a counter in the repository, with `ADD`. See `dynamodb-additional-strategies-uniqueness-sequential-ids-pagination`.
- **Stars:** the item and the counter in the same transaction.
- **Only the open issues:** 20 readings with a filter may bring 3. Use an index with only the open ones.
- **A repository with one million stars:** the stars are in the same partition as the issues. If this matters, move them to `STARS#ana#shop`.

### And in SQL?

There would be five tables, and each search one line with `JOIN`. The seventh search, which someone will ask for tomorrow, would also be one line. Here it may ask for another index and a migration. It is this exchange that you accept.

## Trade-offs

- **The table of keys is the documentation.** Without it, nobody understands the table: keep it in the repository, next to the code.
- **Overloading saves indexes, not work.** With few types, one index per search is clearer.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 21, "Recreating GitHub's Backend", p. 369-412](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Best Practices for Managing Many-to-Many Relationships (adjacency list, materialized graph)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-adjacency-graphs.html) — doc
- [AWS Documentation — Global Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html) — doc
- [AWS Documentation — DynamoDB Transactions (TransactWriteItems)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) — doc
- [AWS Documentation — Best Practices for Designing and Using Partition Keys Effectively](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html) — doc
