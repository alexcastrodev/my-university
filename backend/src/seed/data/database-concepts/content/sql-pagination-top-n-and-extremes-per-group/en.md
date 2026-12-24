---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Showing 20 orders per page seems simple: `limit 20 offset ...`. I measured it with 2 million orders, in PostgreSQL 18, with the right index:

| Page that begins at row | `offset` | Remembering the last row |
|---|---|---|
| 1 | 0.1 ms | |
| 20,000 | 1.0 ms | |
| 1,000,000 | 48 ms | |
| 1,900,000 | **79 ms** | **0.2 ms** |

The farther the page, the slower. This lesson shows the other way, and three similar questions: how to treat ties, how to get the last order of **each** customer, and how to take a sample.

## Use Cases

- Lists with pages, infinite scrolling, and APIs that export everything.
- "The 3 best-selling products of each category."
- The last state of each order, sensor, or user.

## Deep Dive

### Why `offset` becomes slow

```sql
select * from orders
order by created desc, id desc
limit 20 offset 1900000;
```

There is no way to jump to row 1,900,000. The database reads all the previous ones, and throws them away.

And there is an error besides the slowness. If someone creates an order while you read page 1, everything moves down one row. With items 6, 5, 4, 3, 2, 1 and pages of 3:

| | Page 1 | Item 7 arrives | Page 2 |
|---|---|---|---|
| `offset 3` | 6, 5, 4 | | **4**, 3, 2 (4 repeated) |
| remembering the 4 | 6, 5, 4 | | 3, 2, 1 |

### Remember where you stopped

Instead of "skip 1,900,000", say "continue after **this one**":

```sql
select * from orders
where (created, id) < (:last_created, :last_id)   -- the last row of the previous page
order by created desc, id desc
limit 20;
```

With the index, the database goes straight to the place:

```sql
create index on orders (created desc, id desc);
```

Three details:

- **The `id` at the end is necessary**: in my table, 2 million orders have only 500 thousand different times. Without the `id`, you would skip rows with the same time.
- **Compare the two together**, with parentheses. The version with `or` (`created < x or (created = x and id < y)`) gives the same result, but took **55 ms**: the database did not use the index to jump.
- **It does not go to "page 500"**: only to the next one, and to the previous one with the order reversed. For infinite scrolling and APIs, it is what you need.

### The 2 first ones, with a tie

Ana has 90 points, Bruno and Carla 85. `limit 2` returns Ana and Bruno. Carla has the same points and stayed out, by chance.

```sql
select name from score
order by points desc
fetch first 2 rows with ties;
```

It returns the three. If the prize is for "the 2 best scores", this is the right one.

### The last one of each group

The first idea is usually this one:

```sql
select o.*
from orders o
join (select customer, max(created) as latest
      from orders group by customer) g
  on g.customer = o.customer and g.latest = o.created;
```

It returned **100,003** rows for 100,000 customers: three of them had two orders at the same time. The query is wrong, and only shows it with certain data.

Three that give the right result:

| How | Time |
|---|---|
| `max` and join (wrong) | 335 ms |
| `row_number() ... = 1` | 115 ms |
| `distinct on` | 99 ms |
| `lateral`, with the list of customers | **70 ms** |

The shortest one, only in PostgreSQL:

```sql
select distinct on (customer) *
from orders
order by customer, created desc, id desc;
```

The one that works in almost every database, and also gives the 3 last ones, exchanging `= 1` for `<= 3`:

```sql
select * from (
    select *, row_number() over (partition by customer
                                 order by created desc, id desc) as n
    from orders
) x
where n = 1;
```

### When there is a list of the groups

`lateral` does one small search for each customer. With an index on `(customer, created desc, id desc)`, each one reads only what it needs:

```sql
select o.*
from customers c
cross join lateral (
    select * from orders
    where customer = c.id
    order by created desc, id desc
    limit 3
) o;
```

The more orders per customer, the greater the advantage: the others need to read all of them.

### One row in every 100

```sql
select * from (
    select *, row_number() over (order by id) as n from orders
) x
where n % 100 = 0;
```

It reads the whole table. If the sample can be random, [`tablesample`](sql-limiting-and-random-sampling) is much lighter.

## Trade-offs

- **`offset` is fine for few pages**: in an administration screen, nobody goes to page 5,000. Limit the maximum.
- **The total of pages is expensive**: `count(*)` reads everything. Show "next page", or an approximate number.
- **The marker goes to the client**: put the last row in an opaque text, and validate it when it comes back. Do not trust it to decide what the person can see.
- **Order by something that changes**, such as the price, still can repeat or skip rows between pages.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 11, "Advanced Searching", recipes 11.1, 11.2, 11.5, 11.6, p. 335-345 — doc
- [PostgreSQL Documentation — LIMIT and OFFSET](https://www.postgresql.org/docs/current/queries-limit.html) — doc
- [MySQL Reference Manual — SELECT Statement (LIMIT offset, count)](https://dev.mysql.com/doc/refman/8.4/en/select.html) — doc
- [SQL Server Documentation — ORDER BY Clause (OFFSET ... FETCH NEXT)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-order-by-clause-transact-sql) — doc
