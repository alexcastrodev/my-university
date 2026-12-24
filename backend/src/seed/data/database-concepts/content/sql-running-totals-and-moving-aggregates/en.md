---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The balance after each movement, the total up to today, the average of the last 7 days: all of them use `sum() over (...)`. This lesson explains how it works and a detail that changes the result when two rows have the same date.

## Use Cases

- Show the balance on each line of a statement.
- Calculate how much each product represents of the total.
- Smooth a chart with the average of the last days.

## Deep Dive

I ran everything with PostgreSQL 17.

### `group by` joins, `over` does not

With `group by`, several rows become one. With `over`, each row **stays**, and receives the calculation next to it.

```sql
select id, day, amount,
       sum(amount) over (order by day, id) as balance
from movements;
```

### The detail of equal dates

There are two movements on the 2nd:

| id | day | amount | `over (order by day)` | `over (order by day, id)` |
|---|---|---|---|---|
| 1 | 01 | 10 | 10 | 10 |
| 2 | 02 | 20 | **60** | 30 |
| 3 | 02 | 30 | **60** | 60 |
| 4 | 05 | 5 | 65 | 65 |

In the first form, the rows with the same date receive the same total, as if they had entered together. For a statement, this is wrong. Put the `id` at the end of the `order by`, so that there are no ties.

### Only the last rows, or the last days

| What is inside the `over` | Meaning | Value for the 5th |
|---|---|---|
| `rows between 1 preceding and current row` | this row and the previous one | 35 |
| `range between interval '1 day' preceding and current row` | this day and the one before | 5 |

The 3rd and the 4th had no movement. `rows` took the one from the 2nd, and `range` noticed that there was nothing near. For "last 7 days" in a table with gaps, use `range`.

### Percentage of the total

```sql
select product,
       round(100.0 * amount / sum(amount) over (), 1) as percentage
from sales;
```

An empty `over ()` is the whole table. With `over (partition by category)`, the percentage is within each category.

### Filter by the result

`where sum(...) over (...) > 15` gives the error `window functions are not allowed in WHERE`. The `where` runs before. Use a subquery:

```sql
select * from (
  select id, sum(amount) over (order by id) as total from movements
) x
where total > 15;
```

### The difference in time

In 20,000 rows: with `over`, **4 ms**. With a subquery that adds everything again for each row, **9.6 seconds**.

## Trade-offs

- **To show one page of the statement, the balance needs the previous rows.** Calculate it in the subquery, and filter outside.
- **For millions of movements, save the balance** at the end of each day, and add only what came after.
- **Several columns with the same `over`:** give it a name, with `window w as (order by day, id)`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 7, "Working with Numbers", recipes 7.6, 7.7, 7.8, 7.15, p. 178-182, 196-197 — doc
- [PostgreSQL Documentation — Window Functions](https://www.postgresql.org/docs/current/tutorial-window.html) — doc
- [MySQL Reference Manual — Window Function Frame Specification](https://dev.mysql.com/doc/refman/8.4/en/window-functions-frames.html) — doc
- [Microsoft Learn — OVER Clause (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql) — doc
