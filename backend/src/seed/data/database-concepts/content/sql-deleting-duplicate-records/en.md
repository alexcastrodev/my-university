---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Removing repeated rows has three parts: decide which one stays, delete the others and **prevent them from returning**. This lesson does the three, and shows that the most well-known form did not finish in 20 seconds in a table where another one took 0.35.

## Use Cases

- Clean customers registered twice.
- Prepare a table to receive a `unique` rule.
- Choose which of the repeated rows to keep.

## Deep Dive

I ran everything with PostgreSQL 17.

### First, look

```sql
select lower(email), count(*)
from customers
where email is not null
group by lower(email)
having count(*) > 1;
```

Decide what "repeated" means. `a@x` and `A@x` are different for the database, and the same person for you. And whoever does not have an e-mail is not repeated: without the `where`, all the empty ones become a single group, and one of my tests would have deleted a customer because of this.

### Delete, choosing who stays

```sql
begin;

with ranked as (
  select id,
         row_number() over (partition by lower(email) order by id desc) as position
  from customers
  where email is not null
)
delete from customers c
using ranked r
where c.id = r.id and r.position > 1
returning c.*;

-- look at what came out, and only then: commit;
```

`row_number()` numbers each group. The `order by` decides who is number 1, that is, who stays: `id desc` keeps the newest. The `returning` shows what was deleted, and the transaction allows you to undo it.

### The well-known form is slow

In 500,000 rows with 250,000 repetitions:

| Form | Time |
|---|---|
| `where id not in (select min(id) ... group by email)` | **more than 20 s**, I cancelled it |
| `delete ... using` | **0.35 s** |

```sql
delete from customers a
using customers b
where a.email = b.email and a.id > b.id;   -- keeps the smallest id
```

### Before deleting, move the children

If the repeated customer has orders, they need to go to the one that stays. Do an `update orders set customer_id = ...` in the same transaction. With `on delete cascade`, the orders would be **deleted** together, without warning.

### Prevent them from returning

```sql
create unique index on customers (lower(email));
```

Without this, the duplicates come back: the application verifies and inserts, and two simultaneous requests pass. While there are repeated rows, this command fails, which is a good way to prove that the cleaning is finished.

In production, use `create unique index concurrently`, to not block writing.

### A table without an `id`

PostgreSQL has a hidden column, `ctid`, with the position of the row. Use it in the place of the `id`, in the same query. It worked in my test with identical rows. Then add a primary key.

## Trade-offs

- **Make a copy first:** `create table customers_backup as select * from customers`.
- **For millions of rows, delete in blocks,** to not hold locks for a long time.
- **In MySQL, you cannot delete from a table and read it in a subquery** in the same command. Use `join`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 4, "Inserting, Updating, and Deleting", recipe 4.16, p. 85-87 — doc
- [PostgreSQL Documentation — DELETE (USING clause)](https://www.postgresql.org/docs/current/sql-delete.html) — doc
- [MySQL Reference Manual — DELETE Statement (same-table subquery restriction, WITH clause support)](https://dev.mysql.com/doc/refman/8.4/en/delete.html) — doc
- [MySQL Reference Manual — Window Function Restrictions](https://dev.mysql.com/doc/refman/8.4/en/window-function-restrictions.html) — doc
- [Microsoft Learn — WITH common_table_expression (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/with-common-table-expression-transact-sql) — doc
