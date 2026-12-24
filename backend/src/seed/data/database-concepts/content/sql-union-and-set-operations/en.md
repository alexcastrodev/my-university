---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`UNION` joins the rows of two queries. But it also **removes repeated rows**, and this can make money disappear from a report. This lesson shows the error, the difference in time and how to use `INTERSECT` and `EXCEPT`.

## Use Cases

- Join payments that are in two tables.
- Find what exists in one list and not in the other.
- Correct a total that is too low.

## Deep Dive

I ran everything with PostgreSQL 17.

### The total that shrank

Payments by Pix: Ana 50, Ana 50, Bia 30. By card: Ana 50. The correct total is 180.

```sql
select sum(amount) from (select * from pix union     select * from card) p;   --  80
select sum(amount) from (select * from pix union all select * from card) p;   -- 180
```

For `UNION`, the three payments of 50 from Ana are the same row. It keeps one. Notice that it also removed the repetition **inside** the first table.

The rule: use `UNION ALL`. Use `UNION` only when you want to remove repetitions.

### And it is slower

With two queries of 1 million rows:

| | Time |
|---|---|
| `union` | 736 ms |
| `union all` | 58 ms |

To remove repetitions, the database needs to compare all the rows.

### The columns are joined by position

The two queries must have the same quantity of columns and compatible types. The **names do not matter**:

```sql
select name, city from customers
union all
select city, name from suppliers;   -- exchanged, and no error
```

The names in the result come from the first query. The `ORDER BY` goes only at the end, and is valid for everything. To know where each row came from, add a fixed column: `select 'pix' as origin, ...`.

### In both, or only in one

| Operation | Returns |
|---|---|
| `a intersect b` | what is in both |
| `a except b` | what is in `a` and not in `b` |

They also remove repetitions. With the example of the payments, `pix except card` gives 1 row (Bia), and `pix except all card` gives 2: Bia, and the second 50 from Ana.

Different from `<>` and `=`, here two `NULL` are considered equal. This is useful for comparing tables (see `sql-comparing-two-tables-for-equality`).

### The order of the operations

`INTERSECT` is done before `UNION`, like multiplication before addition. Use parentheses when you mix them.

### In other databases

`INTERSECT` and `EXCEPT` exist in MySQL from version 8.0.31 on. In Oracle, `EXCEPT` was called `MINUS`.

## Trade-offs

- **If you join the same table twice, perhaps an `or` or an `in` is enough,** with a single reading.
- **But `union all` can help an `or` between two columns,** when each one has its own index.
- **Filter inside each query,** and not after joining.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 3, "Working with Multiple Tables", recipe 3.1 "Stacking One Rowset atop Another", p. 29-31 — doc
- [PostgreSQL Documentation — Combining Queries (UNION, INTERSECT, EXCEPT)](https://www.postgresql.org/docs/current/queries-union.html) — doc
- [MySQL Reference Manual — UNION Clause](https://dev.mysql.com/doc/refman/8.0/en/union.html) — doc
- [MySQL Reference Manual — Set Operations (INTERSECT, EXCEPT, since 8.0.31)](https://dev.mysql.com/doc/refman/8.0/en/set-operations.html) — doc
- [SQL Server Documentation — Set Operators: UNION (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/set-operators-union-transact-sql) — doc
