---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

If you forget the condition of a `join`, the database combines **each** row of one table with **each** row of the other. There is no error: the report only comes out with too much money, or never finishes. This lesson shows how to notice it before running, and a case where this combination is useful.

## Use Cases

- Discover why a total came out three times larger.
- Understand a query that never finishes.
- Show days without sales in a report.

## Deep Dive

I ran everything with PostgreSQL 17.

### The error

3 customers and 2 orders, which add up to 30:

```sql
select sum(total) from orders;                -- 30
select sum(total) from orders, customers;     -- 90
```

The condition was missing. Each order was counted once for **each** customer.

### With large tables, it does not finish

I asked only for the plan, with 1 million customers and 2 million orders:

```
Nested Loop  (cost=0.00..34766053611.00 rows=2000000000000 width=52)
```

2 trillion rows. This is how to notice it before running: use `explain` and look for a `Nested Loop` **without** a condition and with an absurd `rows`.

### How to avoid it

1. **Write `join ... on`, never a comma.** With a comma, forgetting the condition is valid. With `join`, a missing `on` is a syntax error:

```sql
select sum(o.total)
from orders o
join customers c on c.id = o.customer_id;
```

2. **Count the conditions:** for `n` tables, there are at least `n - 1`.
3. **Verify the key.** A `join` by a column that repeats on both sides, such as the city, also multiplies, and here nobody forgot the `on`.
4. **Be suspicious of `distinct`.** If you added it to "remove duplicates", the problem is probably in the `join`.

### When it is useful

`cross join` makes the combination on purpose. The most common use is to not lose the days without sales:

```sql
select d::date as day, coalesce(sum(o.total), 0) as total
from generate_series(date '2026-01-01', date '2026-01-03', interval '1 day') d
left join orders o on o.day = d
group by d
order by d;
-- 01: 0    02: 10    03: 0
```

With `cross join products`, you would have one row per day **and** product. Write `cross join`, and not a comma: whoever reads knows that it was on purpose.

## Trade-offs

- **`statement_timeout` protects the database** from a query like this. Define a limit for the user of the application and for that of the reports.
- **In tests with few rows, the error passes.** With one customer, the total is correct. Use at least two rows in each table.
- **Limit the size of an intentional combination:** 365 days × 10,000 products are already 3.6 million rows.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 3, "Working with Multiple Tables", recipe 3.8, p. 51 — doc
- [PostgreSQL Documentation — 7.2.1. Joined Tables (CROSS JOIN vs. old-style comma FROM)](https://www.postgresql.org/docs/current/queries-table-expressions.html) — doc
- [MySQL Reference Manual — JOIN Clause](https://dev.mysql.com/doc/refman/8.0/en/join.html) — doc
- [Microsoft Learn — FROM (Transact-SQL), joined tables](https://learn.microsoft.com/en-us/sql/t-sql/queries/from-transact-sql) — doc
