---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A sales report by customer usually hides who bought **nothing**. And, when you include them, `count`, `avg` and `having` give strange answers. This lesson shows the four care points when adding with `left join`.

## Use Cases

- Show all the customers, with zero for those who did not buy.
- Find who bought less than a certain value.
- Calculate a correct average when there are customers without sales.

## Deep Dive

I ran everything with PostgreSQL 17. Ana bought 180, Bia bought 20 and Caio has an order without items.

### 1. `join` removes who has nothing

With `join`, Caio disappeared from the report. With `left join`, he appears:

```sql
select o.customer,
       coalesce(sum(i.price), 0) as total,
       count(i.order_id)         as items
from orders o
left join items i on i.order_id = o.id
group by o.customer;
```

| Customer | `sum(price)` | `coalesce(sum(price), 0)` |
|---|---|---|
| Ana | 180 | 180 |
| Bia | 20 | 20 |
| Caio | `NULL` | 0 |

The `coalesce` goes **outside** the `sum`.

### 2. `count(*)` counts the empty row

For Caio, `count(*)` gives 1 and `count(i.order_id)` gives 0. The `left join` creates a row for him, with the columns of the item empty. Count a column of the table on the right.

### 3. `having` forgets who has `NULL`

Who bought less than 60?

```sql
select o.customer
from orders o left join items i on i.order_id = o.id
group by o.customer
having sum(i.price) < 60;                  -- only Bia

-- with having coalesce(sum(i.price), 0) < 60: Bia and Caio
```

Precisely the customer who bought nothing was missing.

### 4. A filter in the `where` undoes the `left join`

I want only the items from 50 up, without losing customers. In the `where`, whoever has none disappears. Use `filter`, which acts only on that sum:

```sql
select o.customer,
       coalesce(sum(i.price) filter (where i.price >= 50), 0) as large_items
from orders o left join items i on i.order_id = o.id
group by o.customer;
-- Ana 150, Bia 0, Caio 0
```

With several `filter`, you calculate paid, open and cancelled in one reading.

### The average has two answers

For Caio, `avg(price)` is `NULL`, and `avg(coalesce(price, 0))` is 0. "Average of the items sold" and "average per customer, including zero" are different questions. Write in the report which one it is.

## Trade-offs

- **The first table defines who appears.** Start with the one that must be complete: customers, days, products.
- **`filter` is not in MySQL nor in SQL Server.** There, use `sum(case when ... then price end)`.
- **With two `left join` of "many", the values multiply** (see `sql-joins-with-aggregates-avoiding-fanout`).

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 3, "Working with Multiple Tables", recipe 3.10, p. 57-59 — doc
- [PostgreSQL Documentation — Window Functions](https://www.postgresql.org/docs/current/tutorial-window.html) — doc
- [PostgreSQL mailing list — DISTINCT support inside window aggregate functions (WIP patch, still unmerged)](https://www.postgresql.org/message-id/CAN1Pwonf4waD+PWkEFK8ANLua8fPjZ4DmV+hixO62+LiR8gwaA@mail.gmail.com) — doc
- [MySQL Reference Manual — Window Function Concepts and Syntax](https://dev.mysql.com/doc/refman/8.4/en/window-functions-usage.html) — doc
