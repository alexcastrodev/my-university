---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`LIMIT` returns only some rows. It looks simple, but without `ORDER BY` the result can change from one moment to the next. This lesson shows this happening and compares four ways of drawing random rows in a table with one million.

## Use Cases

- Show the 10 most recent orders.
- Draw some customers for a check.
- See some rows of a large table without waiting.

## Deep Dive

I ran everything with PostgreSQL 17.

### `LIMIT` without `ORDER BY` changes by itself

```sql
select id from t limit 3;            -- 1, 2, 3
update t set v = 'b' where id = 1;
select id from t limit 3;            -- 2, 3, 4
```

I only changed another column, and row 1 disappeared from the result. Without an order, the database returns what it finds first. Always write `ORDER BY` together with `LIMIT`.

And the order must not have ties. If two rows have the same date, add the `id` to break the tie: `order by created_at desc, id desc`. Without this, a row can appear on two pages and another on none.

### When a tie matters

Grades: Ana 10, Bia 9, Caio 9, Duda 8. Who are the two best?

```sql
select name from grades order by grade desc limit 2;
-- Ana, Bia

select name from grades order by grade desc fetch first 2 rows with ties;
-- Ana, Bia, Caio
```

`LIMIT` cut Caio without warning. `WITH TIES` includes whoever tied with the last one.

### Draw rows, in a table with 1 million

| Way | Time | Detail |
|---|---|---|
| `order by random() limit 10` | 68 ms | exact, but reads and draws all the rows |
| `tablesample bernoulli (0.001)` | 12 ms | reads everything; the quantity varies: I asked for about 10, 14 came |
| `tablesample system (0.01)` | 0.4 ms | draws **blocks**: rows that are neighbors come together |
| a random `id` with an index | 0.3 ms | one row; ids after a gap have more chance |

For a small table, use `order by random()`. For a quick look at a large table, `tablesample system`. For statistics, `bernoulli`.

### Do not skip many rows

`offset 900000 limit 10` took 37 ms, and `where id > 900000 limit 10`, 0.3 ms. The `offset` reads and discards everything that comes before (see `sql-pagination-top-n-and-extremes-per-group`).

### In other databases

| Database | Way |
|---|---|
| MySQL | `limit 5` |
| SQL Server | `select top (5) ...` or `offset 0 rows fetch next 5 rows only` |
| Oracle | `fetch first 5 rows only` |

## Trade-offs

- **`LIMIT` does not make every query fast.** If there is no index in the order that you asked for, the database orders everything before cutting.
- **`tablesample` draws before the `where`.** With a filter, few rows or none can be left.
- **An API must have a maximum limit.** Without it, a client asks for one million rows.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 1, "Retrieving Records", recipes 1.9 "Limiting the Number of Rows Returned" and 1.10 "Returning n Random Records from a Table", p. 8-11 — doc
- [PostgreSQL Documentation — SELECT (LIMIT/OFFSET, FETCH, TABLESAMPLE)](https://www.postgresql.org/docs/current/sql-select.html) — doc
- [PostgreSQL Documentation — Table Sampling Methods (BERNOULLI, SYSTEM)](https://www.postgresql.org/docs/current/tablesample-method.html) — doc
- [MySQL Reference Manual — SELECT Statement (LIMIT only, no FETCH/TABLESAMPLE)](https://dev.mysql.com/doc/refman/8.0/en/select.html) — doc
- [SQL Server Documentation — ORDER BY (OFFSET/FETCH)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-order-by-clause-transact-sql) — doc
- [SQL Server Documentation — FROM clause (TABLESAMPLE)](https://learn.microsoft.com/en-us/sql/t-sql/queries/from-transact-sql) — doc
