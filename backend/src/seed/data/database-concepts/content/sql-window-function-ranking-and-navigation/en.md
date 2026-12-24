---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Ana has 90 points, Bruno and Carla have 85, and Davi has 70. In which place is Davi: third or fourth? SQL has three functions for this, and each one answers in a different way.

This lesson shows how to choose, and two others that look at the neighboring row: `lag` (the previous one) and `lead` (the next one). They answer "how much did it change since yesterday?" without joining the table with itself.

## Use Cases

- Rankings of sales, games, and exams.
- The difference between one day and the previous one.
- The time between two orders from the same customer.

## Deep Dive

I ran everything with PostgreSQL 18.

### Three answers for a tie

```sql
select name, points,
       row_number() over w,
       rank()       over w,
       dense_rank() over w
from score
window w as (order by points desc);
```

| name | points | `row_number` | `rank` | `dense_rank` |
|---|---|---|---|---|
| Ana | 90 | 1 | 1 | 1 |
| Bruno | 85 | 2 | 2 | 2 |
| Carla | 85 | **3** | **2** | **2** |
| Davi | 70 | 4 | **4** | **3** |

- `row_number`: always different numbers. In a tie, the order is **any one**.
- `rank`: equal in a tie, and then **skips**. It is how it works in the Olympics: two silvers, and no bronze.
- `dense_rank`: equal in a tie, and does **not** skip. It answers "what is the 3rd highest value?".

### Be careful with `row_number` and ties

Bruno came before Carla by chance. Tomorrow it can be the opposite, with the same data. If the result matters, put something unique at the end: `order by points desc, id`.

### Filtering by the place

This does not work:

```sql
select name from score where rank() over (order by points desc) <= 3;
```

PostgreSQL answers `window functions are not allowed in WHERE`. The `where` runs **before** the ranking exists. Put the ranking inside, and filter outside:

```sql
select * from (
    select name, points, rank() over (order by points desc) as place
    from score
) ranked
where place <= 3;
```

### The previous row and the next one

```sql
select day, total,
       lag(total) over w         as before,
       total - lag(total) over w as change,
       lead(day) over w - day    as days_until_next
from sale
window w as (order by day);
```

| day | total | before | change | days_until_next |
|---|---|---|---|---|
| 01 | 100 | | | 1 |
| 02 | 130 | 100 | 30 | 1 |
| 03 | 90 | 130 | -40 | **2** |
| 05 | 120 | 90 | 30 | |

The first row has no previous one, so it comes as `null`. For another value, use `lag(total, 1, 0)`. The 1 says how many rows to go back.

And look at day 03: the next row is 2 days later. `lag` goes to the previous **row**, not to the previous **day**. If a day is missing, you compare with another date without noticing.

### One group at a time

`partition by` starts again for each group. Here, each order looks only at the previous one from the same customer:

```sql
select created,
       lag(created) over (partition by customer order by created, id) as before
from orders;
```

The old way asks for the previous one with a subquery for each row:

```sql
select created,
       (select p.created from orders p
        where p.customer = o.customer and (p.created, p.id) < (o.created, o.id)
        order by p.created desc, p.id desc limit 1) as before
from orders o;
```

With about 40 thousand orders, `lag` took 13 ms and the subquery 31 ms, even with a perfect index for it. Without the index, the subquery would read much more.

### The trap of `last_value`

`last_value(total) over (order by day)` seems to give the last of all. It gives the **current row**: 100, 130, 90, 120. By default, the window goes from the beginning only up to where you are.

Say that you want everything:

```sql
last_value(total) over (order by day
    rows between unbounded preceding and unbounded following)
```

Now all the rows receive 120. Or use `first_value` with the order reversed, which does not have this problem.

## Trade-offs

- **It needs to sort**: an index on `(customer, created)` can avoid this work.
- **Several windows in the same query**: if they have the same order, declare them once with `window w as (...)`. It is easier to read.
- **For only one row per group**, there are quicker ways. See [pagination and extremes per group](sql-pagination-top-n-and-extremes-per-group).
- **For consecutive days without gaps**, see [gaps and islands](sql-gaps-and-islands).

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 11, "Advanced Searching", recipes 11.7, 11.8, 11.9, p. 345-351 — doc
- [PostgreSQL Documentation — Window Functions (row_number, rank, dense_rank, lag, lead)](https://www.postgresql.org/docs/current/functions-window.html) — doc
- [MySQL Reference Manual — Window Function Descriptions (LAG/LEAD offsets, RANK/DENSE_RANK/ROW_NUMBER)](https://dev.mysql.com/doc/refman/8.4/en/window-function-descriptions.html) — doc
- [Microsoft Learn — ROW_NUMBER (Transact-SQL): required ORDER BY and tie nondeterminism](https://learn.microsoft.com/en-us/sql/t-sql/functions/row-number-transact-sql) — doc
- [Microsoft Learn — OVER Clause (Transact-SQL): ranking functions can't accept ROWS or RANGE](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql) — doc
