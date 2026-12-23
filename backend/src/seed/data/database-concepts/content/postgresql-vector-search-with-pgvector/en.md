---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Search by meaning inside PostgreSQL with the **pgvector** extension: store the vector of each text, find the nearest ones, and know how much the index **gets wrong** in exchange for speed.

## Use Cases

- Finding the relevant excerpts to give to a language model (RAG).
- "Similar products" and "related articles".
- Detecting duplicates written in different ways.

## Deep Dive

### The basics

A model transforms each text into a list of numbers, the **embedding**. Texts with a similar meaning have vectors that are close to each other.

```sql
CREATE EXTENSION vector;
CREATE TABLE doc (
    id        bigint PRIMARY KEY,
    tenant    int NOT NULL,
    content   text NOT NULL,
    embedding vector(128) NOT NULL       -- the size depends on the model
);

SELECT id, content FROM doc
ORDER BY embedding <=> $1                -- cosine distance to the vector of the question
LIMIT 10;
```

| Operator | Distance | Index class |
|---|---|---|
| `<=>` | cosine | `vector_cosine_ops` |
| `<->` | Euclidean | `vector_l2_ops` |
| `<#>` | inner product (negative) | `vector_ip_ops` |

The vector of the question and those of the table must come from the **same model**.

### Without an index it is exact, and may be enough

With 50,000 vectors of 128 dimensions, reading all of them took **9 ms**, with the exact answer. If each customer has a few thousand documents, filter by customer and forget the vector index.

### HNSW: fast and approximate

```sql
CREATE INDEX doc_hnsw ON doc USING hnsw (embedding vector_cosine_ops);
```

HNSW, by Malkov and Yashunin, is a graph in layers: the search begins in a layer with few points, jumps to the closest region, and goes down refining. It does not look at everything, so it may fail to return a neighbor that exists. The fraction that it gets right is the **recall**.

`hnsw.ef_search` says how many candidates to keep during the search. The default is 40.

### The recall depends on your data

The same 50,000 vectors, 100 questions, two sets of data:

| `ef_search` | Easy data | Difficult data | Time (difficult) |
|---|---|---|---|
| 10 | 1.00 | 0.06 | 0.14 ms |
| 40 (default) | 1.00 | **0.23** | 0.47 ms |
| 200 | 1.00 | 0.65 | 1.6 ms |
| 1000 | not measured | 0.97 | 6.9 ms |

The easy ones have a structure of 12 dimensions hidden in the 128. The difficult ones are pure noise, the worst case. Real embeddings stay in between. In a third set, with 200 very separate groups, the recall stopped at 0.93 even with `ef_search` at 200.

No error appears. The query answers quickly, with 10 rows, and some of them are wrong.

### Measure yours

```sql
BEGIN;
SET LOCAL enable_indexscan = off;        -- exact answer
SELECT id FROM doc ORDER BY embedding <=> $1 LIMIT 10;
COMMIT;
```

Do this for about 100 real questions, compare with the answer of the index, and choose the `ef_search` that reaches the recall you need. If it does not reach, create a denser index: in the difficult data, `WITH (m = 32, ef_construction = 200)` raised the recall from 0.65 to 0.92 with the same `ef_search` of 200, in twice the time.

### Filter and vector together

```sql
SELECT id FROM doc WHERE tenant = 7
ORDER BY embedding <=> $1 LIMIT 10;
```

The customer 7 has 100 of the 50,000 documents. Forcing the HNSW index:

| | Rows | Time |
|---|---|---|
| `hnsw.iterative_scan = off` | **0** | 0.4 ms |
| `strict_order` | 10 | 12 ms |
| common index on `tenant`, and exact ordering | 10 | **0.15 ms** |

With `off`, the index brings 40 candidates, none is from customer 7, and the answer is empty. Since pgvector 1.0, the default for HNSW is the iterative scan, which continues searching. In earlier versions the default is `off`, and this bug is common.

Even iterative, it stops after `hnsw.max_scan_tuples` (20,000). In a table with 100,000 documents, it returned 7 of the 10. The best option was the simplest: an index on `tenant`. The planner chose it by itself.

### The index that is not used

The operator needs to match the class of the index. With an index of `vector_cosine_ops`, ordering by `<->` reads the whole table, without a warning. Without `LIMIT` it is not used either. Check with `EXPLAIN`.

### Size

| 50,000 vectors of 128 | |
|---|---|
| Table | 28 MB |
| HNSW index | 40 MB |
| HNSW index with `halfvec` | 27 MB |

`halfvec` uses 2 bytes per number instead of 4. With models of 1,536 dimensions, multiply by about 12. The HNSW search is only fast when the index fits in memory.

```sql
CREATE INDEX ON doc USING hnsw ((embedding::halfvec(128)) halfvec_cosine_ops);
```

The query needs to have the same conversion.

### Meaning is not everything

A vector search for "error ORA-01555" may bring texts about errors in general. Codes, names and exact terms are a matter for full-text search. The common solution is to do both and join them by position (see `postgresql-full-text-search-and-trigrams`).

## Trade-offs

- **An advantage of staying in PostgreSQL**: the text, the permission and the vector change in the same transaction, and the filter is an ordinary `WHERE`.
- **A specialized database** makes sense with hundreds of millions of vectors, or when the search competes for memory with the rest of the system.
- **Changing the model requires recalculating everything.** Store the name of the model, and create a new column instead of mixing them.
- **The nearest is not always near.** There are always 10 results, even for a question without an answer. Set a maximum distance.
- **Building the index is heavy.** Do it after the initial load, with a high `maintenance_work_mem`.

## Documentation Links

- [pgvector](https://github.com/pgvector/pgvector) - doc
- [Yu. A. Malkov and D. A. Yashunin, "Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs", IEEE TPAMI, 2018](https://doi.org/10.1109/TPAMI.2018.2889473) - paper
