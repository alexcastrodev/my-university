---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

An update in DynamoDB is a small text, the *expression*. With it, the database does the calculation, verifies the condition and saves, in a single step, without anyone in the middle. This lesson shows the four parts, the errors that everyone finds at the beginning, and when a library helps.

## Use Cases

- Add to a counter or to a list without reading before.
- Prevent two people from overwriting each other.
- Understand a `ValidationException`.

## Deep Dive

I ran everything in *DynamoDB Local*.

### An update

```javascript
await db.send(new UpdateCommand({
  TableName: "app",
  Key: { PK: "USER#1", SK: "PROFILE" },
  UpdateExpression: "SET #name = :name, tags = list_append(if_not_exists(tags, :empty), :new) ADD visits :one REMOVE draft",
  ConditionExpression: "attribute_exists(PK)",
  ExpressionAttributeNames: { "#name": "name" },
  ExpressionAttributeValues: { ":name": "Ana", ":empty": [], ":new": ["vip"], ":one": 1 }
}))
```

| Word | Does |
|---|---|
| `SET` | saves a value, or calculates with it |
| `ADD` | adds to a number, or includes in a *set* |
| `REMOVE` | deletes a field |
| `DELETE` | takes items out of a *set* |

`#name` is an alias for the name of a field, and `:name` for a value. Use an alias always: more than 500 words are reserved, such as `name`, `status` and `date`.

### Errors that I obtained

| I did | Result |
|---|---|
| `SET n = n + :one`, without the field `n` | error |
| `ADD n :one`, without the field `n` | works: starts at 0 |
| `list_append` in a list that does not exist | error: use `if_not_exists` |
| `SET address.home = :c`, without `address` | error: create the map before |
| A value declared and not used | error |

### A condition

Without it, the last one to save wins, and nobody knows. With a version number:

```javascript
await db.send(new UpdateCommand({
  TableName: "app",
  Key: { PK: "USER#1", SK: "PROFILE" },
  UpdateExpression: "SET email = :email, version = version + :one",
  ConditionExpression: "version = :read",
  ExpressionAttributeValues: { ":email": "new@example.com", ":one": 1, ":read": 1 }
}))
```

Three updates at the same time, all with version 1: one worked, and two received `ConditionalCheckFailedException`. Whoever receives it reads again, and decides.

To know what was there, ask for `ReturnValuesOnConditionCheckFailure: "ALL_OLD"`: the error comes with the current item, without another reading.

A write refused by the condition is also charged.

### Repeat without doing twice

The SDK repeats by itself when the network fails. A `SET` repeated does no harm, but an `ADD` can add twice. In a transaction, send a `ClientRequestToken`: I sent the same one twice, and it added only once.

### Do I use a library?

A traditional ORM hides the searches, and here it is important to see them: a `user.orders` innocent can become 20 requests. But writing expressions by hand is tiring, and gives errors.

The middle path is a library made for DynamoDB, that builds the keys and the expressions, and leaves you to choose the operation:

| Language | Library |
|---|---|
| JavaScript | ElectroDB, DynamoDB Toolbox |
| Java | DynamoDB Enhanced Client |
| Python | the `boto3` itself, with `Key` and `Attr` |

### In JavaScript

`0.1 + 0.2` is saved as `0.30000000000000004`: keep money in cents. And a `Date` gives an error: convert it with `toISOString()`.

## Trade-offs

- **An `Update` charges for the entire item,** even changing one field: 3 units for an item of 3 KB.
- **Separate what changes a lot** (a counter) from what is large (a text), in two items.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 5, "Using the DynamoDB API", p. 77-93, and Chapter 6, "Expressions", p. 95-119](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — DynamoDB Expressions Overview](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.html) — doc
- [AWS Documentation — Expression Attribute Names and Values](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ExpressionAttributeNames.html) — doc
- [AWS Documentation — Update Expressions (SET, REMOVE, ADD, DELETE)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html) — doc
- [AWS Documentation — Condition Expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ConditionExpressions.html) — doc
- [AWS Documentation — PartiQL for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ql-reference.html) — doc
- [AWS SDK for JavaScript v3 — DynamoDBDocumentClient (lib-dynamodb)](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/Package/-aws-sdk-lib-dynamodb/) — doc
- [ElectroDB — DynamoDB library documentation](https://electrodb.dev/) — doc
- [DynamoDB Toolbox — documentation](https://www.dynamodbtoolbox.com/) — doc
