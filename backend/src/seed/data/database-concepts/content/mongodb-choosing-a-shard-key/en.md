---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The shard key decides in which server each document stays. With the date as the key, in my test, the 40,000 documents went to **the same server**, and the other stayed empty. This lesson gives three questions to choose well, and shows how to correct a bad choice.

## Use Cases

- Choose the key before dividing a collection.
- Understand why only one shard works.
- Change a key that went wrong.

## Deep Dive

I ran everything with MongoDB 8.3 and two shards.

### Three questions

1. **Does it have many different values?** `country` has few: the data of one country cannot be divided.
2. **Does a value repeat too much?** If one customer has half of the orders, their shard has half of the work.
3. **Does it always grow?** Dates and `ObjectId` always go to the end, and the end is in a single shard.

And one more, the most important for reading: **is it in your most common searches?** If not, each one goes to all the shards.

### The three types

| Key | Distribution (40,000) | Search by `user` | Range |
|---|---|---|---|
| `{ at: 1 }`, a date | **40,000 and 0** | all | one |
| `{ user: "hashed" }` | 20,140 and 19,860 | one | all |
| `{ user: 1, at: 1 }` | depends on the users | one | one, within a user |

The first is the classic error: MongoDB can move the old data afterwards, but all the new writes continue going to the same place.

The third is the most useful in practice: "the last orders of this customer" goes to one shard, already in order. And, as the date also separates, a large customer can be divided.

### How the hash spreads

Similar values go to distant places. The calculation below is an illustration, not that of MongoDB:

```viz
type: formula
capacity = 6
chunkSize = 4294967296 / capacity
slot = floor((hash(item) + 2147483648) / chunkSize)
---
aliceroberts
bjornsvensson
carlos_mendes
dpatel
emma.wu
fatima_zahra
```

### What the key prevents

- **Unique indexes** need to begin with the key. A hash key does not guarantee unique values.
- **The field can be missing**, and it counts as `null`: all of those go to the same place.
- **The value can be changed**, and the document moves to another shard. It is slower than a common update.

### Close to the user

Zones tie a range of the key to certain shards. It serves to keep the data of a country in that country:

```javascript
sh.addShardToZone("s1", "EU")
sh.updateZoneKeyRange("app.customers", { country: "PT", user: MinKey() }, { country: "PT", user: MaxKey() }, "EU")
```

### I chose wrong. Now what?

| Command | Does |
|---|---|
| `refineCollectionShardKey` | adds a field at the end of the key. Fast, moves nothing |
| `reshardCollection` | changes the entire key, with the application running |

```javascript
db.adminCommand({ reshardCollection: "app.orders", key: { user: "hashed" } })
```

By default, it takes **at least 5 minutes**, even with little data. It rewrites everything, so it needs free disk space, and at the end it blocks writes for a moment (up to 2 seconds). My 40,000 documents left "all in one" and became 20,140 and 19,860.

Before choosing, the command `analyzeShardKey` evaluates a candidate with your real data.

## Trade-offs

- **There is no perfect key.** Choose for the most frequent search, and accept that the rare ones go to all.
- **Hash when the searches are for one item at a time.** Composite when you list items of the same owner.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 16, "Choosing a Shard Key", p. 340-359](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Choose a Shard Key](https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/) — doc
- [MongoDB Documentation — Hashed Sharding](https://www.mongodb.com/docs/manual/core/hashed-sharding/) — doc
- [MongoDB Documentation — Ranged Sharding](https://www.mongodb.com/docs/manual/core/ranged-sharding/) — doc
- [MongoDB Documentation — Shard Keys (cardinality, frequency, monotonicity)](https://www.mongodb.com/docs/manual/core/sharding-shard-key/) — doc
- [MongoDB Documentation — Reshard a Collection (reshardCollection)](https://www.mongodb.com/docs/manual/core/sharding-reshard-a-collection/) — doc
- [MongoDB Documentation — Refine a Shard Key (refineCollectionShardKey)](https://www.mongodb.com/docs/manual/core/sharding-refine-a-shard-key/) — doc
- [MongoDB Documentation — Zones and Zone Sharding](https://www.mongodb.com/docs/manual/core/zone-sharding/) — doc
- [MongoDB Documentation — Sharded Cluster Balancer](https://www.mongodb.com/docs/manual/core/sharding-balancer-administration/) — doc
- [MongoDB Documentation — Data Partitioning with Chunks](https://www.mongodb.com/docs/manual/core/sharding-data-partitioning/) — doc
- [MongoDB Documentation — Hashed Indexes](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-hashed/) — doc
- [MongoDB Documentation — Shard a GridFS Data Store](https://www.mongodb.com/docs/manual/tutorial/shard-gridfs-data/) — doc
