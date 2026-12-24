---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Two common questions: "which customers have **never** bought?" and "show all the customers, with the orders **if there are any**". Both have a trap that returns a wrong result without an error. This lesson shows the two, and a query that went from 0.3 to more than 20 seconds.

## Use Cases

- Find customers without orders or products without sales.
- Add optional data to a report without losing rows.
- Correct a `NOT IN` that returns nothing.

## Deep Dive

I ran everything with PostgreSQL 17: 1 million customers and 2 million orders.

### Who has never bought

```sql
select *
from customers c
where not exists (select 1 from orders o where o.customer_id = c.id);
```

| Way | Time |
|---|---|
| `not exists` | 313 ms |
| `left join ... where o.id is null` | 320 ms |
| `not in (select customer_id from orders)` | **more than 20 s**, I cancelled it |

The first two take almost the same time. Prefer `not exists`: it says what you want.

### `NOT IN` has another problem: `NULL`

```sql
select n from (values ('Porto'), ('Faro')) c(n)
where n not in (select city from customers);
-- no row
```

Faro is not in the table and should appear. But one customer has a `NULL` city, and "Faro is different from I do not know" is not true. **One** `NULL` in the list empties the whole result.

It is also the reason for the slowness: because of this rule, the database cannot use the fast plan. With a list written by hand, such as `not in (1, 2, 3)`, there is no problem.

### `LEFT JOIN` that loses rows

I want all the customers, with the paid orders if there are any:

```sql
select name, total from customers
left join orders on customer_id = customers.id
where status = 'paid';
-- Ana 10

select name, total from customers
left join orders on customer_id = customers.id and status = 'paid';
-- Ana 10, Bia NULL, Caio NULL
```

In the first one, `where` ran **after** the join and removed Bia and Caio, because their `status` is not `'paid'`. The `left join` became a common `join`.

The rule: a condition about the optional table goes in the `on`. A condition about the main table goes in the `where`.

### Count without counting the empty

```sql
select name, count(*), count(o.customer_id)
from customers left join orders o on o.customer_id = customers.id
group by name;
-- Caio | 1 | 0
```

Caio has no orders, but `count(*)` counted his row. Count a column of the optional table.

### Who has bought

For "has at least one", use `exists`, and not `join`. With `join`, a customer with three orders appears three times, and a `distinct` only hides this.

## Trade-offs

- **`exists` stops at the first row found.** With an index on the foreign key, it is quick.
- **PostgreSQL does not create an index on the foreign key by itself.** Create it: it helps here and when deleting.
- **Several `left join` with "many" on each side multiply the rows** (see `sql-joins-with-aggregates-avoiding-fanout`).

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 3, "Working with Multiple Tables", recipes 3.5-3.6, p. 40-43 — doc
- [MySQL Reference Manual — Outer Join Optimization](https://dev.mysql.com/doc/refman/8.4/en/outer-join-optimization.html) — doc
- [PostgreSQL Documentation — Explicit Joins (LEFT/RIGHT/FULL JOIN)](https://www.postgresql.org/docs/current/queries-table-expressions.html) — doc
- [SQL Server Documentation — Subqueries (scalar subqueries in the SELECT list)](https://learn.microsoft.com/en-us/sql/relational-databases/performance/subqueries) — doc
