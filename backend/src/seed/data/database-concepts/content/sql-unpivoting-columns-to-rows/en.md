---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A spreadsheet arrives with the columns `jan`, `feb`, `mar`. To add, filter or draw a chart, you want one **row** per month. This lesson shows how to do this in one command, what happens with the empty cells, and how to calculate the average of several columns correctly.

## Use Cases

- Import a spreadsheet with one column per month.
- Calculate the largest value or the average between columns.
- Correct a table with `phone1`, `phone2`, `phone3`.

## Deep Dive

I ran everything with PostgreSQL 17.

### `lateral` with `values`

```sql
select b.id, m.month, m.amount
from budget b
cross join lateral (values
  (date '2026-01-01', b.jan),
  (date '2026-02-01', b.feb),
  (date '2026-03-01', b.mar)
) as m(month, amount)
where m.amount is not null;
```

For each row of the table, `values` creates three. Take the opportunity to exchange the name of the column for a real date.

Decide what an empty cell means. Without the last line, it becomes a row with `null`. "Did not sell" and "did not inform" are different: only remove it if nobody needs this information.

### And `union all`?

The older form is one `select` per column, joined by `union all`. With 6 columns and 1 million rows in memory:

| Form | Time |
|---|---|
| `union all`, 6 readings | 369 ms |
| `lateral`, 1 reading | 447 ms |

You will find texts that say that `lateral` is always faster, because it reads the table only once. In this test, it was not. It tends to win when reading is expensive: a table on disk, or a heavy query in the place of the table. Choose it because it is short, and because the filter is written only once.

### Many columns

If the list is long, JSON avoids writing each one:

```sql
select b.id, e.key as month, e.value
from budget b
cross join lateral jsonb_each_text(to_jsonb(b) - 'id') as e(key, value);
```

A new column enters by itself, which can be good or bad. All the values become text.

### Calculate between columns

With the values 10, empty and 30:

| Calculation | Result |
|---|---|
| `jan + feb + mar` | **`NULL`** |
| `greatest(jan, feb, mar)` | 30 |
| average with `values` | 20 |

```sql
select id, (select avg(x) from (values (jan), (feb), (mar)) as t(x)) as average
from budget;
```

An addition with an empty value is empty. The functions `avg` and `sum` skip the `null`.

### If the table is yours, change it

`phone1`, `phone2` and `phone3` are a sign that a table is missing. To search, you need to look in three columns, and the fourth phone does not fit. Move them to `phones (customer_id, phone)`, with the same command above inside an `insert`.

## Trade-offs

- **All the columns must have the same type.** If necessary, convert with `::text`.
- **The number of rows is multiplied by the number of columns.** Filter before.
- **SQL Server has `unpivot`,** which removes the empty ones without warning. `cross apply (values ...)` keeps them.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 12, "Reporting and Reshaping", recipes 12.3, 12.4, p. 377-382 — doc
- [Microsoft Learn — Using PIVOT and UNPIVOT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/from-using-pivot-and-unpivot) — doc
- [PostgreSQL Documentation — LATERAL Subqueries](https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-LATERAL) — doc
- [MySQL Reference Manual — Lateral Derived Tables (8.0.14+)](https://dev.mysql.com/doc/refman/8.4/en/lateral-derived-tables.html) — doc
