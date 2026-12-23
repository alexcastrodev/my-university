---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Choose the type of index by the question the query asks. B-tree answers equality, ranges and ordering, and it is the right choice most of the time. GIN, BRIN, partial and covering indexes solve cases in which a common B-tree is too big or does not work at all.

## Use Cases

- A screen lists the 10 oldest pending orders, in a table where almost everything is already done.
- An event table with billions of rows, always queried by period.
- A search for a piece of text in the middle of a name, or for a key inside a `jsonb` column.

## Deep Dive

Measured in PostgreSQL 18, with a table `orders` of 2 million rows (240 MB).

### The choice in one table

| Type | Answers | Example |
|---|---|---|
| B-tree | `=`, `<`, `>`, `BETWEEN`, `ORDER BY`, text prefix | keys, dates, status |
| GIN | "contains", with several values per row | `jsonb`, arrays, full text, pieces of text |
| BRIN | ranges, in a huge table written in order | events by date |
| GiST | overlap and proximity | periods, geography |

And three variations that apply to a B-tree: with several columns, **partial** (`WHERE`) and **covering** (`INCLUDE`).

### The size of each one

| Index | Size |
|---|---|
| B-tree on `customer_id` including `total` | 60 MB |
| B-tree on `created_at` | 43 MB |
| B-tree on `customer_id` | 18 MB |
| GIN on `payload` (`jsonb`) | 13 MB |
| B-tree on `created_at`, only the pending ones | 416 kB |
| BRIN on `created_at` | 24 kB |

### Partial: index only what you look for

```sql
CREATE INDEX ON orders (created_at) WHERE status = 'pending';

SELECT * FROM orders WHERE status = 'pending' ORDER BY created_at LIMIT 10;
```

With the common index on `created_at`, PostgreSQL walked through 1,764 orders that did not matter until it found 10 pending ones: 35 pages. With the partial index, 11 pages, and the index is 100 times smaller. The query must repeat the condition of the index, or it is not used.

### Covering: answer without visiting the table

```sql
CREATE INDEX ON orders (customer_id) INCLUDE (total);

SELECT sum(total) FROM orders WHERE customer_id = 4242;
-- Index Only Scan, Heap Fetches: 0, 4 pages
```

If all the columns of the query are in the index, the table is not read. `Heap Fetches` must be close to zero. If it is high, `VACUUM` is late, because it is `VACUUM` that marks which pages can skip the check.

### BRIN: 24 kB for 2 million rows

BRIN stores only the minimum and the maximum of each block of 128 pages. To find one day:

| Table | Index | Pages read | Time |
|---|---|---|---|
| written in date order | B-tree, 43 MB | 20 | 0.7 ms |
| written in date order | BRIN, 24 kB | 261 | 1.1 ms |
| shuffled rows | BRIN | 30,826 (all) | 154 ms |

It is excellent when the physical order follows the column, and useless when it does not. Before you create it, check: `SELECT correlation FROM pg_stats WHERE tablename = 'orders' AND attname = 'created_at'`. It should be close to 1 or -1.

### Text: prefix and middle

```sql
SELECT * FROM people WHERE name LIKE 'abc12%';    -- a common B-tree was NOT used
SELECT * FROM people WHERE name LIKE '%abc12%';   -- no B-tree can help
```

- **Prefix**: in a database with a linguistic collation, such as `en_US.utf8`, create the index with `text_pattern_ops`: `CREATE INDEX ON people (name text_pattern_ops)`.
- **Middle**: use trigrams. `CREATE EXTENSION pg_trgm; CREATE INDEX ON people USING gin (name gin_trgm_ops)`. In 300,000 names, from 22 ms to 0.5 ms.

### Several columns: the order matters

An index on `(status, customer_id)` works as a phone book: ordered by the first, and then by the second. Put first the columns compared with `=`, and after them the one of the range or of the ordering.

Since PostgreSQL 18, **skip scan** can use this index even when the query has only `customer_id`: it jumps between the values of `status`. In the test it did 7 searches in the index and took 0.115 ms. It works well because `status` has only 3 values. With thousands of values, it does not pay off.

## Trade-offs

- **Each index is paid at every write.** Inserting 200,000 rows took 108 ms in a table without indexes and 1,254 ms with six. Look for the ones nobody uses: `SELECT * FROM pg_stat_user_indexes WHERE idx_scan = 0`, remembering that a replica has its own count.
- **A common `CREATE INDEX` blocks writes.** In production, use `CREATE INDEX CONCURRENTLY` (see `postgresql-concurrent-index-creation`).
- **Two indexes with the same beginning are usually one too many.** `(a)` is redundant when there is `(a, b)`, except when `(a)` is much smaller and very used.
- **An index does not fix a wrong estimate.** Read the plan before creating one (see `postgresql-explain-and-the-query-planner`).

## Documentation Links

- [PostgreSQL Documentation: Index Types](https://www.postgresql.org/docs/18/indexes-types.html) - doc
- [PostgreSQL Documentation: Partial Indexes](https://www.postgresql.org/docs/18/indexes-partial.html) - doc
- [PostgreSQL Documentation: BRIN Indexes](https://www.postgresql.org/docs/18/brin.html) - doc
- [PostgreSQL Documentation: pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html) - doc
- [Comer, "The Ubiquitous B-Tree", ACM Computing Surveys, 1979](https://doi.org/10.1145/356770.356776) - paper
