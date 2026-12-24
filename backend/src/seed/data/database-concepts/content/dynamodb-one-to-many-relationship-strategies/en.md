---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A customer has many orders. A company has many users. In SQL it is a foreign key and a `JOIN`. In DynamoDB there are four ways, and the choice depends on how many children there are, and on how you search them. This lesson compares the four.

## Use Cases

- Keep the addresses of a customer.
- List the users of a company.
- Find the stores of a country, a city or a district.

## Deep Dive

I ran the examples in *DynamoDB Local*.

```mermaid
flowchart TD
    A{"Few items, always read<br/>with the parent?"} -->|yes| B["A list inside the item"]
    A -->|no| C{"Do you search the children<br/>by the parent?"}
    C -->|yes| D["Same PK, one SK per child"]
    C -->|"also by another field"| E["An index with that field"]
```

### 1. Inside the item

For a few children, that nobody searches alone:

```javascript
const customer = {
  PK: "CUSTOMER#ana", SK: "CUSTOMER",
  addresses: { home: { city: "Lisboa" }, work: { city: "Porto" } }
}
```

A single reading brings everything. But the item has a limit of 400 KB, and each write charges for the **entire** item. Define a maximum, such as 10 addresses.

### 2. Copy the data of the parent to the child

The name of the author, in each post. It avoids one more search. The question is what happens when it changes:

| The data | Copy? |
|---|---|
| Never changes: date of birth, price paid | yes |
| Rarely changes, few copies | yes, and update all |
| Changes a lot, or has thousands of copies | no |

I updated a name in 300 copies: 300 writes and **600 units**, because the item was also in an index. And during the update, the two names exist.

### 3. The same partition: the most common

| PK | SK |
|---|---|
| `ORG#1` | `#META` |
| `ORG#1` | `USER#ana` |
| `ORG#1` | `USER#bia` |

```javascript
const { Items } = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :org",
  ExpressionAttributeValues: { ":org": "ORG#1" }
}))
```

It returned the company first (`#` comes before the letters), and then the users in order. To bring only the users, add `begins_with(SK, "USER#")`.

### 4. An index

When the child already has another place, or you search in two ways. The ticket is in `TICKET#7`, and needs to appear in the list of the user: give it `GSI1PK = "USER#ana"` and `GSI1SK = "2026-12-24#7"`.

### Several levels

Country, city, postal code. Put the levels in the sort key, from the largest to the smallest:

| PK | SK |
|---|---|
| `STORE#PT` | `Lisboa#1100#0` |
| `STORE#PT` | `Lisboa#1200#1` |
| `STORE#PT` | `Porto#4000#2` |

`begins_with(SK, "Lisboa#")` brought the two of Lisboa. But "all with postal code 1200, in any city" is not possible: levels only work from left to right.

## Trade-offs

- **Counting the children is not free.** `Select: "COUNT"` reads all of them. If it is a number that appears a lot, keep a counter in the parent.
- **A parent with millions of children** is a hot partition. Divide by month: `ORG#1#2026-12`.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 11, "Strategies for one-to-many relationships", p. 182-198](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Best Practices for Modeling Relational Data in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-relational-modeling.html) — doc
- [AWS Documentation — Query](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.html) — doc
- [AWS Documentation — Best Practices for Using Sort Keys to Organize Data](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-sort-keys.html) — doc
- [AWS Documentation — Service, Account, and Table Quotas in Amazon DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html) — doc
- [AWS Documentation — Managing Complex Workflows with DynamoDB Transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) — doc
