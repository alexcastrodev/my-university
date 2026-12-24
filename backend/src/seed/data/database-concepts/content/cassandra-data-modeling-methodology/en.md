---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

In Cassandra, each search has its own table. The same message can be saved twice: once by room, once by author. This lesson does the design of a chat step by step, and shows how to calculate if a partition will get too large.

## Use Cases

- Design tables for a new application.
- Review a design before production.
- Divide a partition that grows without stopping.

## Deep Dive

I ran the examples with Cassandra 5.0.

### Step 1: list the searches

| # | Search | Order |
|---|---|---|
| 1 | The last messages of a room | from the most recent |
| 2 | The messages of an author | from the most recent |

Without this list, do not continue: a search that appears later is a new table, and a copy of the old data.

### Step 2: one table per search

The partition key is what comes after the "of". The clustering columns are the order.

```sql
CREATE TABLE app.messages_by_room (
  room   text,
  day    date,
  id     timeuuid,
  author text,
  body   text,
  PRIMARY KEY ((room, day), id)
) WITH CLUSTERING ORDER BY (id DESC);

CREATE TABLE app.messages_by_author (
  author text,
  month  text,
  id     timeuuid,
  room   text,
  body   text,
  PRIMARY KEY ((author, month), id)
) WITH CLUSTERING ORDER BY (id DESC);
```

The name says which search it answers. The message is in both: disk is cheap, and searching in several nodes is not.

### Step 3: calculate the size of the partition

If the key were only `room`, a room would grow forever. Up to 100 MB and 100,000 rows is a good rule: beyond that, reading and compaction become slow.

| Key | Messages of 500 bytes, 50,000 per day | Size |
|---|---|---|
| `room` | 18 million in a year | 9 GB: **bad** |
| `(room, day)` | 50,000 | 25 MB: good |

The `day` is called *bucket*. The price: to show the last messages, the application searches today, and if they are few, yesterday.

And the opposite: `(room, second)` would create thousands of tiny partitions, and each screen would do many searches.

### Step 4: check the hot partition

If all the writes of a moment go to one key, such as `day` alone, a single group of nodes works, and the others watch. The partition key needs something that varies a lot at the same time.

### Step 5: keep the copies equal

```sql
BEGIN BATCH
  INSERT INTO app.messages_by_room (room, day, id, author, body)
  VALUES ('java', '2026-12-24', 50554d6e-29bb-11e5-b345-feff819cdc9f, 'ana', 'Hello');
  INSERT INTO app.messages_by_author (author, month, id, room, body)
  VALUES ('ana', '2026-12', 50554d6e-29bb-11e5-b345-feff819cdc9f, 'java', 'Hello');
APPLY BATCH;
```

The `BATCH` guarantees that all of them will be done, even if a node falls in the middle. It does not make it faster: with many rows of different partitions, it is **slower**, and Cassandra warns from 5 KB on. To load data, send the writes separately, in parallel.

### Errors of those who come from SQL

| Temptation | Why not |
|---|---|
| Normalize, and join in the application | one search becomes 20 |
| An index for each filter | see `cassandra-storage-attached-indexes` |
| Use as a queue: write, read, delete | thousands of deletion marks to skip |
| Order by any column | the order is fixed when creating the table |

## Trade-offs

- **Changing a repeated piece of data is your work:** the name of the author in one million messages. Save the identifier, if the name changes.
- **Three or four tables per thing is common.** If you need ten, the choice of database may be wrong.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 5, "Data Modeling", p. 130-162](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Data Modeling](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/index.html) — doc
- [Apache Cassandra Documentation — Evaluating and Refining Data Models (partition size and disk size formulas)](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/data-modeling_refining.html) — doc
- [Apache Cassandra Documentation — Defining Application Queries](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/data-modeling_queries.html) — doc
- [Apache Cassandra Documentation — Cassandra Data Modeling Tools](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/data-modeling_tools.html) — doc
- [Apache Cassandra Documentation — Partitions](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#partitioning) — doc
- [Apache Cassandra Documentation — CREATE TABLE (primary keys, clustering order, static columns)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/ddl.html#create-table) — doc
- [Apache Cassandra Blog — Apache Cassandra 5.0 Features: Storage Attached Indexes](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Features-Storage-Attached-Indexes.html) — doc
