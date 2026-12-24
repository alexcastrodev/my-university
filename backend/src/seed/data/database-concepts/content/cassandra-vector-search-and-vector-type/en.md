---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Since version 5, Cassandra keeps vectors and searches by meaning. In my test, asking for the 10 closest found only **26%** of the correct ones. Asking for 100, 78%. This lesson shows how to create it, and why you need to measure the quality before trusting it.

## Use Cases

- Search similar texts in data that is already in Cassandra.
- Give documents to an AI model (RAG).
- Compare with other options before choosing.

## Deep Dive

I ran everything with Cassandra 5.0.

### Create

```sql
CREATE TABLE app.docs (
  id    int PRIMARY KEY,
  lang  text,
  title text,
  e     vector<float, 3>
);

CREATE INDEX docs_e ON app.docs (e) USING 'sai'
WITH OPTIONS = {'similarity_function': 'cosine'};

CREATE INDEX docs_lang ON app.docs (lang) USING 'sai';
```

The number is the size of the vector of your AI model: 768, 1024, 1536. One of another size is refused, with a clear error. Cassandra warns when creating the index: this search is **experimental**.

### Search

```sql
SELECT id, title, similarity_cosine(e, [1, 0, 0]) AS score
FROM app.docs
ORDER BY e ANN OF [1, 0, 0]
LIMIT 10;
```

`ANN` means approximate: it does not compare with all of them, and can miss. The `LIMIT` is required.

### How much it misses

20,000 random vectors of 64 numbers. For each search, I calculated the 10 truly closest, and compared:

| Search | Correct ones found |
|---|---|
| `LIMIT 10` | **26%** |
| `LIMIT 100`, and staying with the 10 best | 78% |
| With a filter that leaves 1% of the documents, `LIMIT 10` | 84% |

Random vectors are the worst case: those of real texts form groups, and the result tends to be much better. But this shows that you need to **measure with your data**. Unlike other databases, here there is no parameter "how many candidates": the way is to ask for more, and reorder in the application.

It took between 3 and 8 ms.

### With a filter

```sql
SELECT id, title FROM app.docs
WHERE lang = 'pt'
ORDER BY e ANN OF [1, 0, 0]
LIMIT 10;
```

The column of the filter needs a SAI index. The filter works together with the search: I asked for 10, and received 10.

### Limits of this version

- Only with consistency `ONE` or `LOCAL_ONE`.
- No pages: ask for everything at once.
- Without the partition key, it asks all the nodes.

### Which database?

| You already have | Use |
|---|---|
| PostgreSQL | `pgvector` |
| MongoDB, DynamoDB | their own search |
| Cassandra, with many writes | this one, after measuring |
| Nothing yet | `pgvector`, or a specific database |

## Trade-offs

- **When you change the AI model,** all the vectors need to be calculated again: leave room for a second column.
- **Vectors take space:** 1,024 numbers are 4 KB per row, times the number of copies.

## Documentation Links

- [Apache Cassandra Documentation — Vector Search Overview](https://cassandra.apache.org/doc/latest/cassandra/vector-search/overview.html) — doc
- [Apache Cassandra Documentation — Vector Search Concepts](https://cassandra.apache.org/doc/latest/cassandra/vector-search/concepts.html) — doc
- [Apache Cassandra Documentation — Working with Vector Search](https://cassandra.apache.org/doc/latest/cassandra/vector-search/vector-search-working-with.html) — doc
- [Apache Cassandra Documentation — Vector Search Data Modeling](https://cassandra.apache.org/doc/latest/cassandra/vector-search/data-modeling.html) — doc
- [Apache Cassandra Documentation — Vector Search Quickstart](https://cassandra.apache.org/doc/latest/cassandra/getting-started/vector-search-quickstart.html) — doc
- [Apache Cassandra Documentation — CQL Data Types (VECTOR)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/types.html) — doc
- [Apache Cassandra Documentation — Storage-Attached Indexing (SAI) Overview](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/sai/sai-overview.html) — doc
- [Apache Cassandra Wiki — CEP-30: Approximate Nearest Neighbor (ANN) Vector Search via Storage-Attached Indexes](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=255069753) — doc
