---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

You need a second search in the same table. In Cassandra there are four ways: another table, the new index, the old index and the materialized view. The last one seems perfect, but it comes **turned off**, and Cassandra itself says not to use it in production. This lesson compares the four.

## Use Cases

- Choose how to answer a new search.
- Understand a system that already uses views.
- Replace an old index.

## Deep Dive

I ran everything with Cassandra 5.0.

### The four ways

| | Who keeps it equal | In 2026 |
|---|---|---|
| Another table | your application | the safest, for the main searches |
| SAI index | Cassandra | good for secondary searches |
| Old index | Cassandra | avoid in new tables |
| Materialized view | Cassandra | experimental |

### Another table

Two writes, in a `BATCH`. It is more code, but you know what happens. See `cassandra-data-modeling-methodology`.

### The old index

```sql
CREATE INDEX ON app.readings (country);
```

Without `USING 'sai'`, this is what you create. It goes wrong in the two extremes: a column with few different values (all the "active" ones) returns half of the table; and one with almost unique values (e-mail) asks all the nodes to find one row. It also does not accept ranges (`>`).

Always write `USING 'sai'`, if you are on version 5.

### The materialized view

A copy of the table, with another key, that Cassandra updates by itself:

```sql
CREATE MATERIALIZED VIEW app.readings_by_country AS
  SELECT country, sensor, at, n, temp FROM app.readings
  WHERE country IS NOT NULL AND sensor IS NOT NULL
    AND at IS NOT NULL AND n IS NOT NULL
  PRIMARY KEY ((country, sensor), at, n);
```

The first attempt gave an error:

```text
Materialized views are disabled. Enable in cassandra.yaml to use.
```

After turning on `materialized_views_enabled`, it came with a warning:

```text
Materialized views are experimental and are not recommended for production use.
```

In the test, on one node, it worked: it copied 400,000 rows in less than 25 seconds, and when I changed the country of a row, it left one place and appeared in the other. It also does not let you write directly in it.

The problem is in the failures: the view can become different from the table, and there is no command that verifies and corrects this. You only discover it when a customer complains. The way out is to delete it and create it again.

It also makes each write more expensive: Cassandra needs to read the old value before.

### If the system already uses views

1. Compare, periodically, a sample of the view with the table.
2. Do repairs in the table **and** in the view.
3. For new searches, use another table or SAI.

## Trade-offs

- **Another table asks for a load of the old data.** Write a program that reads the first by ranges of token.
- **Many copies multiply the disk:** three tables, with three copies each, are nine times the data.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 7, "Extending Designs" (Secondary Indexes, SASI, Materialized Views)](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — When to Use an Index (legacy secondary indexes, 2i)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/2i/2i-when-to-use.html) — doc
- [Apache Cassandra Documentation — CQL Indexing Overview](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/2i/2i-overview.html) — doc
- [Apache Cassandra Documentation — CQL Materialized Views](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/mvs.html) — doc
- [Apache Cassandra Jira — CASSANDRA-9928 (Support multiple non-primary key columns in materialized view primary key)](https://issues.apache.org/jira/browse/CASSANDRA-9928) — doc
