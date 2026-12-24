---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`NULL` means "I do not know the value". Because of this, comparisons with it do not answer yes or no, and rows disappear from the result without an error. This lesson shows the cases that most deceive, and how to search for a part of a text without a slow query.

## Use Cases

- Discover why a filter "lost" rows.
- Calculate an average when there are empty values.
- Search for customers by a part of the name.

## Deep Dive

I ran everything with PostgreSQL 17, in a table with 1 million customers. In 250,000 of them, the city is `NULL`.

### Rows that disappear

Who is **not** from Porto?

```sql
select count(*) from customers where city <> 'Porto';                  -- 500000
select count(*) from customers where city is distinct from 'Porto';    -- 750000
```

The first one left out the 250,000 without a city. `NULL <> 'Porto'` is not true: it is `NULL`, and `where` only accepts what is true. `is distinct from` treats `NULL` as a value.

To search for them, use `city is null`. `city = null` never finds anything.

### `NULL` spreads

| Expression | Result |
|---|---|
| `1 + null` | `NULL` |
| `'a' \|\| null` | `NULL`: the whole text disappears |
| `concat('a', null)` | `a` |
| `coalesce(null, 0)` | `0` |

### Counts and averages ignore `NULL`

| Expression | Result for 10, `NULL`, 20 |
|---|---|
| `count(*)` | 3 |
| `count(x)` | 2 |
| `avg(x)` | **15** |
| `avg(coalesce(x, 0))` | **10** |

No result is wrong. Decide what the empty value means: "did not answer" or "zero". And `sum` without any row gives `NULL`, not 0: use `coalesce(sum(x), 0)`.

### A `unique` column accepts several `NULL`

I inserted two rows with `NULL` in a `unique` column, and it accepted both. If only one can be empty: `unique nulls not distinct`, from PostgreSQL 15 on.

### Search for a part of the text

`%` is any quantity of characters, and `_` is exactly one. `LIKE` differentiates uppercase; `ILIKE` does not.

| Search | Index | Time |
|---|---|---|
| `like 'Customer 99999%'` | `btree (name text_pattern_ops)` | 0.4 ms |
| `like '%99999'` | none that serves | 21 ms |
| `like '%99999'` | `gin (name gin_trgm_ops)` | 3.8 ms |

A common index works like a dictionary: it helps when you know the **beginning**. For any part, use the `pg_trgm` extension:

```sql
create extension pg_trgm;
create index on customers using gin (name gin_trgm_ops);
```

If the text comes from the user, escape `%` and `_`. Otherwise, a search for `%` returns everything (see `testing-jdbc-and-spring-jdbc`).

## Trade-offs

- **Use `not null` whenever the value is required.** Each column that accepts `NULL` is one more case in all the queries.
- **An index with `pg_trgm` is large and makes writing slower.** Create it only in the columns that have a search.
- **For a search by words, with plurals and relevance, `LIKE` is not enough.** Use the text search of PostgreSQL.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 1, "Retrieving Records", recipes 1.11-1.13, p. 11-13 — doc
- [PostgreSQL Documentation — Pattern Matching (LIKE, ILIKE)](https://www.postgresql.org/docs/current/functions-matching.html) — doc
- [PostgreSQL Documentation — pg_trgm (trigram indexes for fast substring search)](https://www.postgresql.org/docs/current/pgtrgm.html) — doc
- [MySQL Reference Manual — Collation and default collations](https://dev.mysql.com/doc/refman/8.0/en/charset-collate.html) — doc
- [SQL Server Documentation — ISNULL (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/isnull-transact-sql) — doc
- [PostgreSQL/ISO SQL — COALESCE](https://www.postgresql.org/docs/current/functions-conditional.html) — doc
