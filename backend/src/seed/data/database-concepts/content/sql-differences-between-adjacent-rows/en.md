---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"How much did it change since last month?" To answer, each row needs to see the previous one. This is what `lag()` does. This lesson shows three errors that give a wrong number without an error, and how to fill in empty values with the last known one.

## Use Cases

- Calculate the growth of each month.
- See how many days passed between two purchases of a customer.
- Fill in the gaps of a sensor.

## Deep Dive

I ran everything with PostgreSQL 17.

### The previous row

```sql
select customer, day, balance,
       balance - lag(balance) over (partition by customer order by day) as change
from balances
order by customer, day;
```

| customer | day | balance | change |
|---|---|---|---|
| Ana | 01-01 | 100 | `NULL` |
| Ana | 02-01 | 150 | 50 |
| Ana | 04-01 | 120 | -30 |
| Bia | 01-01 | 10 | `NULL` |
| Bia | 02-01 | 30 | 20 |

`lead()` does the same with the next row. The first row of each customer has no previous one: `NULL` means "there is nothing to compare".

### Error 1: forget the `partition by`

Without it, the first row of Bia is compared with the last one of Ana: the change comes out **-110**. The number looks possible, and nobody notices.

### Error 2: filter before calculating

I want to show only from February on:

| Where the filter is | Change of Ana in February |
|---|---|
| `where` in the same query | `NULL` |
| `where` outside, in a subquery | 50 |

The `where` runs first, removes January, and February is left without a previous one.

### Error 3: "previous row" is not "previous month"

Ana has no March. The change in April is compared with February, 59 days earlier. If this matters, calculate also `day - lag(day) over (...)`, or create the missing months with `generate_series` (see `sql-quarter-and-calendar-generation`).

### Percentage of growth

```sql
select round(100.0 * (balance - previous) / nullif(previous, 0), 1) as growth
```

`nullif` exchanges 0 for `NULL`, and avoids the error of division by zero. Growing "from zero" does not have a percentage.

### Fill in with the last known value

A sensor sent 20, empty, empty, 22, empty:

```sql
select hour, temperature,
       first_value(temperature) over (partition by grp order by hour) as filled
from (
  select *, count(temperature) over (order by hour) as grp
  from readings
) x;
```

The result: 20, 20, 20, 22, 22. The trick is in `count(temperature)`: it ignores the empty ones, so it only increases when a value arrives. Each value and the empty ones after it form a group.

In other databases, `lag(...) ignore nulls` does this directly. PostgreSQL 17 does not accept it.

## Trade-offs

- **The `order by` inside the `over` must not have ties.** With two rows on the same day, the "previous one" can be either of them. Add the `id`.
- **An index on `(customer, day)`** avoids ordering the whole table.
- **Filling in is inventing.** Mark in the screen what was measured and what was repeated.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 10, "Working with Ranges", recipes 10.2, 10.4, p. 317-323, 326-330 — doc
- [PostgreSQL Documentation — Window Functions (lag, lead, first_value, last_value; RESPECT/IGNORE NULLS not implemented)](https://www.postgresql.org/docs/current/functions-window.html) — doc
- [MySQL Reference Manual — Window Function Descriptions (LAG/LEAD literal offset, null_treatment restrictions)](https://dev.mysql.com/doc/refman/8.4/en/window-function-descriptions.html) — doc
- [Microsoft Learn — LAG (Transact-SQL): expression offsets and IGNORE NULLS (SQL Server 2022+)](https://learn.microsoft.com/en-us/sql/t-sql/functions/lag-transact-sql) — doc
- [Microsoft Learn — LAST_VALUE (Transact-SQL): IGNORE NULLS and default frame behavior](https://learn.microsoft.com/en-us/sql/t-sql/functions/last-value-transact-sql) — doc
