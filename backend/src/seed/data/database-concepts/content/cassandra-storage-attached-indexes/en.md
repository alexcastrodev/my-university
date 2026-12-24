---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Before version 5, searching by a column outside the key in Cassandra was almost always a bad idea. The new index, SAI, changes this: my search fell from 329 to 17 ms. But it is not free, nor does it work like that of SQL. This lesson shows when to use it.

## Use Cases

- Filter within a partition by another column.
- Avoid one more table for a rare search.
- Search text without caring about accents.

## Deep Dive

I ran everything with Cassandra 5.0, one node, and 400,000 rows in 100 partitions.

### Create

```sql
CREATE INDEX readings_temp    ON app.readings (temp)    USING 'sai';
CREATE INDEX readings_country ON app.readings (country) USING 'sai';
```

| Search | Time |
|---|---|
| Without an index, with `ALLOW FILTERING` | 329 ms |
| With SAI, in the entire table | 17 ms |
| With SAI, **within a partition** | **7 ms** |

The three found 400 rows.

### What it accepts

| | |
|---|---|
| `temp = 25`, `temp >= 28` | yes |
| `country = 'PT' AND temp = 25` | yes, joins the two indexes |
| `temp = 25 OR temp = 30` | error: CQL does not have `OR` |
| `country LIKE 'P%'` | error |
| `ORDER BY` | error, except by vector |

### The care: how many nodes does it ask?

Each node indexes only its own data. If the search includes the partition key, it goes to the nodes of that partition. If not, it needs to ask **all** the groups of copies. In my test there was a single node, and therefore the 17 ms look good. With 30 nodes, it is much more work per search.

| Use SAI | Create another table |
|---|---|
| Together with the partition key | The most frequent search of the system |
| A rare search, of administration | A search by something almost unique, such as the e-mail |
| Several optional filters | |

### Text

```sql
CREATE INDEX people_name ON app.people (name) USING 'sai'
WITH OPTIONS = {'case_sensitive': 'false', 'normalize': 'true', 'ascii': 'true'};

SELECT * FROM app.people WHERE name = 'sao joao';
```

It found `São João`. It compares the entire value, and not a word in the middle: it does not replace a search engine.

### The price

The files of the two indexes occupied 5.8 MB of the 14 MB of the table: 41%. And each write updates them. Create the ones you use, and not one per column.

Creating it works in the background. A search right afterwards gave the error `INDEX_NOT_AVAILABLE`. Before using it, see if it is ready:

```sql
SELECT index_name, is_queryable FROM system_views.sai_column_indexes;
```

## Trade-offs

- **It does not replace the modeling:** it is for the secondary searches. The main one continues with its own table.
- **Before version 5,** none of this exists: the old index is another, and worse. See `cassandra-secondary-indexes-and-materialized-views`.

## Documentation Links

- [Apache Cassandra Documentation — Storage-Attached Indexing (SAI) Overview](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/sai/sai-overview.html) — doc
- [Apache Cassandra Documentation — Storage-Attached Indexing (SAI) Concepts](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/sai/sai-concepts.html) — doc
- [Apache Cassandra Documentation — Storage-Attached Indexing (SAI) Quickstart](https://cassandra.apache.org/doc/latest/cassandra/getting-started/sai-quickstart.html) — doc
- [Apache Cassandra Documentation — SAI FAQ](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/sai/sai-faq.html) — doc
- [Apache Cassandra Documentation — When to Use an Index (legacy secondary indexes, 2i)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/2i/2i-when-to-use.html) — doc
- [Apache Cassandra Documentation — Vector Search Quickstart](https://cassandra.apache.org/doc/latest/cassandra/getting-started/vector-search-quickstart.html) — doc
- [Apache Cassandra Blog — Apache Cassandra 5.0 Features: Storage Attached Indexes](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Features-Storage-Attached-Indexes.html) — doc
