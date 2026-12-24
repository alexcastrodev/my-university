---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

An order has several items. If you join the two tables and add the shipping, it is counted **once per item**, and the total comes out too large. There is no error. This lesson shows the problem, a popular solution that is also wrong, and the correct one.

## Use Cases

- Discover why the total of a report is larger than that of the bank.
- Add values of the order and of the items in the same query.
- Review a query with several `join` and a `sum`.

## Deep Dive

I ran everything with PostgreSQL 17.

### The error

Ana has two orders, each with shipping of 10. The first has two items, and the second, one. The correct shipping is **20**.

```sql
select o.customer, sum(o.shipping), sum(i.price)
from orders o
join items i on i.order_id = o.id
group by o.customer;
```

| Way | Shipping of Ana |
|---|---|
| the query above | **30** |
| with `sum(distinct o.shipping)` | **10** |
| adding before joining | 20 |

In the `join`, order 1 appears in two rows, and its shipping of 10 is added twice.

### `distinct` does not solve it

`sum(distinct ...)` removes equal **values**, not equal orders. The two orders have shipping of 10, and it counted only one. In a test in which the values are all different, the result would be correct, and the error would go to production.

### With two tables, it gets worse

Order 1 has two items and two payments. In the `join`, there are 2 × 2 = 4 rows. Ana should have 180 in items and 200 paid:

| | Items | Paid |
|---|---|---|
| joining everything | **330** | **360** |
| adding before | 180 | 200 |

### The solution: add first, join afterwards

```sql
select o.customer,
       sum(o.shipping) as shipping,
       sum(i.total)    as items,
       sum(p.total)    as paid
from orders o
left join (select order_id, sum(price)  as total from items    group by order_id) i on i.order_id = o.id
left join (select order_id, sum(amount) as total from payments group by order_id) p on p.order_id = o.id
group by o.customer;
```

Each subquery returns **one row per order**. The `join` no longer multiplies anything.

To only count orders, `count(distinct o.id)` is correct, because the `id` never repeats: it gave 2, and `count(*)` gave 3.

### How to notice it

Before each `sum`, ask: "in this result, can one row of this table appear more than once?" To verify, compare the total with a query of only one table:

```sql
select sum(shipping) from orders;
```

## Trade-offs

- **The subquery adds the whole table.** If you filter by one customer, `left join lateral` calculates only what is necessary.
- **Do not add `distinct` until it "works".** It hides the problem, and the database works more.
- **In an ORM, this also happens** when you load two lists with `join fetch`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 3, "Working with Multiple Tables", recipe 3.9, p. 52-56 — doc
- [PostgreSQL Documentation — Window Functions](https://www.postgresql.org/docs/current/tutorial-window.html) — doc
- [MySQL Reference Manual — Window Function Concepts and Syntax](https://dev.mysql.com/doc/refman/8.4/en/window-functions-usage.html) — doc
- [Microsoft Learn — OVER Clause (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql) — doc
