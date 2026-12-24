---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The language of Cassandra, CQL, looks like SQL, and this deceives: an `INSERT` does not check if the row exists, and an `UPDATE` creates it if it does not. This lesson shows the primary key in two parts, and the differences that cause errors for those who come from SQL.

## Use Cases

- Create the first table in Cassandra.
- Understand the error about `ALLOW FILTERING`.
- Make data expire by itself.

## Deep Dive

I ran everything with Cassandra 5.0 and 50,000 rows.

### A table

```sql
CREATE KEYSPACE app
  WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3};

CREATE TABLE app.readings (
  sensor  text,
  at      timestamp,
  n       int,
  country text,
  temp    int,
  PRIMARY KEY ((sensor), at, n)
) WITH CLUSTERING ORDER BY (at DESC, n ASC);
```

A *keyspace* is like a database, and says how many copies the data has. The primary key has two parts:

| Part | Here | Decides |
|---|---|---|
| Partition key | `sensor` | in which nodes the data stays |
| Clustering | `at`, `n` | the order within the partition |

The rows of a sensor stay together, already in order, from the most recent. Therefore this is fast:

```sql
SELECT at, temp FROM app.readings WHERE sensor = 's1' LIMIT 10;
```

### What you can ask for

| Search | Result |
|---|---|
| By `sensor` | works |
| By `sensor` and a range of `at` | works |
| By `sensor` and `n`, without `at` | error: you cannot skip a column |
| By `country` | error: asks for `ALLOW FILTERING` |
| `ORDER BY temp` | error: only by the columns of the key |

`ALLOW FILTERING` makes the error disappear, but reads the entire table. Accept it only together with the partition key.

### `INSERT` and `UPDATE` are the same

| I did | Result |
|---|---|
| `INSERT` in a row that exists, without `country` | changed the `temp`, and **kept** the old `country` |
| `UPDATE` in a row that does not exist | **created** the row |

There is no error of a repeated key. If you need one, use `IF NOT EXISTS`, which is slower.

### The last date wins

Each value keeps the time at which it was written. With two values, the one with the most recent time stays, and not the one that arrived last. I wrote 10 with a date in the future, and then 20:

```sql
SELECT temp, writetime(temp) FROM app.readings WHERE sensor = 'clock';
```

It returned **10**. A server with the clock ahead causes this: keep NTP on all of them.

### Data that expires

```sql
INSERT INTO app.readings (sensor, at, n, temp)
VALUES ('s1', toTimestamp(now()), 1, 21) USING TTL 86400;
```

After 86,400 seconds it does not appear anymore, at the right time. For the entire table: `WITH default_time_to_live = 86400`.

### Types that help

- `timeuuid`: unique, and in order of time. Good for the clustering column.
- `counter`: only adds and subtracts, in its own table.
- `list`, `set`, `map`: for a few items. They are read whole.
- `vector<float, 3>`: for search by meaning.

## Trade-offs

- **The primary key does not change.** Another key is another table.
- **Saving `null` is deleting:** it creates a mark that slows the reading. Leave the column out.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 4, "The Cassandra Query Language", p. 94-128](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — CQL Data Types](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/types.html) — doc
- [Apache Cassandra Documentation — CQL Data Definition (keyspaces, tables, primary keys)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/ddl.html) — doc
- [Apache Cassandra Documentation — CQL Data Manipulation (INSERT, UPDATE, DELETE, USING TTL and TIMESTAMP)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html) — doc
- [Apache Cassandra Documentation — CQL Functions (writetime, ttl, uuid, now, toTimestamp)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/functions.html) — doc
- [Apache Cassandra Documentation — Vector CQL Data Type](https://cassandra.apache.org/doc/latest/cassandra/reference/vector-data-type.html) — doc
