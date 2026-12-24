---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I deleted 116,000 documents by mistake in a test, and recovered them with a backup of 8 MB. The recovery only works if you have already practiced. This lesson shows the numbers to follow in MongoDB, how to find a slow search, and how to make a copy that serves.

## Use Cases

- Discover why the database got slow today.
- Choose which alerts to create.
- Make a backup, and recover only one collection.

## Deep Dive

I ran everything with MongoDB 8.3.

### Find the slow search

```javascript
db.setProfilingLevel(1, { slowms: 100 })

db.system.profile.find().sort({ millis: -1 }).limit(5)
```

Each record shows the time, how many documents were read and the plan. In my test it caught one of 33 ms, with `COLLSCAN` and 200,000 documents read: an index is missing. The profile can keep pieces of data from the searches: treat it as sensitive.

To see what is happening **now**, `db.currentOp()`. To stop an operation, `db.killOp(id)`.

### The numbers that matter

```javascript
const s = db.serverStatus()
s.connections.current
s.wiredTiger.cache["bytes currently in the cache"]
s.wiredTiger.cache["pages read into cache"]
```

| Number | Alert when |
|---|---|
| Free disk | less than 20% |
| Replication delay | more than 10 seconds |
| Pages read from the disk per second | grows and stays: the data in use no longer fit in memory |
| Connections | close to the limit, or growing without stopping (a client created per request) |
| Oplog time | less than one day |

For the last one, `rs.printReplicationInfo()`: it is how long a node can stay out and return without copying everything.

By default, the cache uses half of the memory of the machine (less 1 GB). In a container, define the limit: `--wiredTigerCacheSizeGB`.

For graphs, use the Prometheus exporter or the panel of Atlas. `mongostat` and `mongotop` serve for looking at the moment.

### Make a copy

```bash
mongodump --uri "$MONGO_URI" --db shop --gzip --archive=shop.gz
```

400,000 documents in half a second, 8 MB. To recover:

```bash
# to another name, to verify without touching the original
mongorestore --uri "$MONGO_URI" --gzip --archive=shop.gz --nsFrom "shop.*" --nsTo "check.*"

# only one collection, in the original place
mongorestore --uri "$MONGO_URI" --gzip --archive=shop.gz --nsInclude shop.orders
```

The second returned the 116,000 deleted ones, and "failed" in the 84,000 that still existed: `mongorestore` **only inserts**, and does not correct changed documents. For this there is `--drop`, which deletes the collection first.

### Which backup?

| | Good for | Care |
|---|---|---|
| `mongodump` | up to tens of GB, or one collection | writes that happen during the copy make it uneven; in a replica set, use `--oplog` |
| Copy of the disk (snapshot) | large databases | needs to include the journal, on the same volume |
| Atlas, or Ops Manager | returning to a specific minute | paid |

`--oplog` only works in a replica set: on a single server it gave an error.

### The rule

Keep the copies **in another place**, with another password. And once a month, recover one to a test database and count the documents. A backup never tested is a hope.

## Trade-offs

- **Make the copy from a secondary:** reading everything pushes the data in use out of the memory.
- **A sharded cluster** needs a coordinated copy: use the tool of the provider.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 22-23, "Monitoring MongoDB" and "Making Backups", p. 425-447](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Monitor for and Improve Performance](https://www.mongodb.com/docs/manual/administration/monitoring/) — doc
- [MongoDB Documentation — mongostat](https://www.mongodb.com/docs/database-tools/mongostat/) — doc
- [MongoDB Documentation — mongotop](https://www.mongodb.com/docs/database-tools/mongotop/) — doc
- [MongoDB Documentation — dbCommand serverStatus](https://www.mongodb.com/docs/manual/reference/command/serverStatus/) — doc
- [MongoDB Documentation — Atlas Cloud Backup Overview](https://www.mongodb.com/docs/atlas/backup/cloud-backup/overview/) — doc
- [MongoDB Documentation — mongodump](https://www.mongodb.com/docs/manual/reference/program/mongodump/) — doc
- [MongoDB Documentation — Back Up a Self-Managed Sharded Cluster with Database Dumps](https://www.mongodb.com/docs/manual/tutorial/backup-sharded-cluster-with-database-dumps/) — doc
- [MongoDB Documentation — Cloud Manager Overview](https://www.mongodb.com/docs/cloud-manager/) — doc
- [MongoDB Documentation — Ops Manager Overview](https://www.mongodb.com/docs/ops-manager/current/) — doc
