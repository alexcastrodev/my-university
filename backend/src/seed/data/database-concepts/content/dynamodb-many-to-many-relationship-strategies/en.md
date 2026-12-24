---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A student does several courses, and a course has several students. You need the list on both sides. In DynamoDB this is solved with one item per enrollment, and an index that reads the same items backwards. This lesson shows it working, and two common errors.

## Use Cases

- Students and courses, actors and films, users and groups.
- List "who likes this" and "what I like".
- Decide if the relation is too complex for DynamoDB.

## Deep Dive

I ran the examples in *DynamoDB Local*.

### One item per relation

```javascript
const enrollment = {
  PK: "COURSE#1", SK: "STUDENT#1",
  GSI1PK: "STUDENT#1", GSI1SK: "COURSE#1",
  grade: 9
}
```

The table answers one side, and the index answers the other:

| Search | Result |
|---|---|
| Table, `PK = COURSE#1` | `STUDENT#1`, `STUDENT#2`, and the course |
| Index, `GSI1PK = STUDENT#1` | the student, `COURSE#1`, `COURSE#2` |

What belongs to the relation, such as the grade, stays in this item. Follow it in a complete example, with films and actors:

```viz
type: graph
node MTOY ToyStory 0 1
node MCAST CastAway 0 4
node RTA Role1 2 0
node RTH Role2 2 2
node RCH Role3 2 4
node AALLEN Allen 4 0
node AHANKS Hanks 4 3
edge MTOY RTA directed
edge MTOY RTH directed
edge MCAST RCH directed
edge AALLEN RTA directed
edge AHANKS RTH directed
edge AHANKS RCH directed
---
visit MTOY | Query the base table with PK = MOVIE#ToyStory. First item back is the Movie item itself (SK = MOVIE#ToyStory), carrying the mutable attributes -- box office receipts, IMDB score.
traverse MTOY RTA | Same item collection, so the same Query response: Role1, SK = ACTOR#TimAllen. It sorts before ACTOR#TomHanks, so it comes back first.
visit RTA | A Role item IS the edge. It holds only what is true about the performance -- the character played, the billing order -- and none of that ever changes.
traverse MTOY RTH | Next item in the collection: Role2, SK = ACTOR#TomHanks.
visit RTH | One Query has now returned the Movie plus every Role in it. No join, no second call: the pre-join was materialized at write time.
mark MCAST | Cast Away sits under a different partition key, so that Query never read it and was never charged for it.
visit AHANKS | Opposite direction now: Query the inverted index (index PK = SK, index SK = PK) with ACTOR#TomHanks. His Actor item, with its own mutable attributes, comes back first.
traverse AHANKS RTH | In the index, Hanks and his Role items share an item collection. Role2 again -- the exact same physical item, read from the other side.
traverse AHANKS RCH | And Role3, his role in Cast Away. One Query: the actor plus every movie he was in.
visit RCH | Nothing was duplicated to make both directions work. Only the keys were rearranged by the index.
traverse MCAST RCH | Walking Role3 back the other way reaches the Cast Away Movie item -- the shared Hanks node is what makes this many-to-many rather than two separate one-to-manys.
visit MCAST | Cast Away's own collection on the base table answers "who was in Cast Away" with its own single Query, same as Toy Story did.
traverse AALLEN RTA | Tim Allen's collection in the index holds Role1 only -- an actor with one credit is just the degenerate case of the same shape.
visit AALLEN | Seven items, two Query calls, every node reached. That is the whole adjacency list.
```

### The name of the other side

The list of the student brings `COURSE#1`, but not the title. Two ways out:

- **Copy the title** to the enrollment, if it almost never changes.
- **Search the titles afterwards**, with `BatchGet`: up to 100 at a time.

With `BatchGet`, compare what you asked for with what came: I asked for two, one did not exist, and one came, without an error. The items also arrive out of order, and may be missing in `UnprocessedKeys`: ask again.

### Likes, and the counter

Avoid the double like and keep the total, in the same transaction:

```javascript
await db.send(new TransactWriteCommand({
  TransactItems: [
    { Put: {
        TableName: "app",
        Item: { PK: "REPO#1", SK: "STAR#ana" },
        ConditionExpression: "attribute_not_exists(PK)"
    } },
    { Update: {
        TableName: "app",
        Key: { PK: "REPO#1", SK: "REPO" },
        UpdateExpression: "ADD stars :one",
        ExpressionAttributeValues: { ":one": 1 }
    } }
  ]
}))
```

The second attempt of the same person was refused, and the total continued at 1.

### The two errors

- **A list of identifiers on each side.** You need to update two items, they grow without limit, and one day they disagree.
- **Two items per relation, without a transaction.** If the second fails, the student sees the course, but the course does not see the student. With the index, there is a single item.

### When not to use DynamoDB

"Friends of my friends who like the same films" crosses the relation several times. Each step is a set of searches. For this there are graph databases, such as Neo4j, or a `JOIN` in SQL.

## Trade-offs

- **The index comes a little late.** After enrolling, the list of the student may take milliseconds to show it.
- **A very popular item** (a group with millions) is a hot partition.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 12, "Strategies for many-to-many relationships", p. 200-214](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Best Practices for Modeling Relational Data in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-relational-modeling.html) — doc
- [AWS Documentation — Best Practices for Managing Many-to-Many Relationships (adjacency list, materialized graph)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-adjacency-graphs.html) — doc
- [AWS Documentation — Global Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html) — doc
- [AWS Documentation — BatchGetItem API reference (100 item / 16 MB limits)](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_BatchGetItem.html) — doc
