---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A report with the sales of each store, the subtotal of each region and the grand total can come from a single query, with `rollup`. This lesson shows how to use it and how to not confuse a subtotal with a sale without a store.

## Use Cases

- Create a report with subtotals and a grand total.
- Replace three queries joined with `union all`.
- Calculate totals per region and per store in the same reading.

## Deep Dive

I ran everything with PostgreSQL 17.

### The basic form

`group by rollup (region, store)` creates three levels: region with store, only region, and everything. The rows of total come with `NULL` in the columns that were joined:

| region | store | sum |
|---|---|---|
| Norte | A | 10 |
| Norte | B | 20 |
| Norte | `NULL` | 30 |
| Sul | C | 30 |
| Sul | `NULL` | **5** |
| Sul | `NULL` | **35** |
| `NULL` | `NULL` | 65 |

Look at the two rows of Sul with `NULL`. One is a sale without a registered store, and the other is the subtotal. They look the same.

### `grouping()` says which one is the total

It returns 1 when the column was joined, and 0 when the `NULL` came from the data. The complete report:

```sql
select case when grouping(region) = 1 then 'TOTAL' else region end as region,
       case when grouping(region) = 1 then ''
            when grouping(store) = 1  then 'subtotal'
            else coalesce(store, 'no store')
       end as store,
       sum(amount) as amount
from sales
group by rollup (region, store)
order by grouping(region), sales.region, grouping(store), sales.store;
```

It gave "Sul, no store, 5" and "Sul, subtotal, 35". With `coalesce(store, 'subtotal')`, which is the common form, the two rows would have the same name.

`grouping` in the `order by` puts each subtotal below its rows, and the total at the end.

### Which levels to calculate

| Command | Levels for region and store |
|---|---|
| `rollup (region, store)` | both, region, total |
| `cube (region, store)` | both, region, store, total |
| `grouping sets ((region), (store), ())` | only the ones you list |

Use `rollup` when one column is inside the other: year and month, country and city. The order matters. Use `grouping sets` when you want precise control.

### And the time?

In 1 million rows, with two columns: `rollup` took 108 ms, and three queries with `union all`, 126 ms. In this test the gain in time was small. The larger gain is in having one query: a filter forgotten in one of the three parts makes the total not match.

## Trade-offs

- **Do not add the column afterwards.** The subtotals are in the result, and the sum counts everything more than once.
- **`count(distinct ...)` and averages are correct in each level,** because the database recalculates them. Adding the partial results would not be.
- **If the screen already adds the values,** a simple `group by` is enough.
- **MySQL uses `group by region, store with rollup`** and does not have `cube` nor `grouping sets`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 12, "Reporting and Reshaping", recipes 12.12, 12.13, 12.14, p. 397-412 — doc
- [PostgreSQL Documentation — GROUPING SETS, CUBE, and ROLLUP](https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-GROUPING-SETS) — doc
- [MySQL Reference Manual — GROUP BY Modifiers (WITH ROLLUP, GROUPING())](https://dev.mysql.com/doc/refman/8.4/en/group-by-modifiers.html) — doc
- [MySQL HeatWave User Guide — GROUP BY Modifiers (CUBE and GROUPING SETS, HeatWave only)](https://dev.mysql.com/doc/heatwave/en/mys-hw-group-by-modifiers.html) — doc
- [Microsoft Learn — GROUP BY (Transact-SQL): ROLLUP, CUBE, GROUPING SETS](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-group-by-transact-sql) — doc
