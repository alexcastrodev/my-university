---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Deleting rows based on another table is where a small error costs the most. In one of my tests, a wrong column name **deleted the whole table**, without an error. This lesson shows how to delete safely, what the foreign keys do and why a `delete` can be slow.

## Use Cases

- Delete the customers that are in a list.
- Delete a record that has children in other tables.
- Discover why deleting 500 rows takes seconds.

## Deep Dive

I ran everything with PostgreSQL 17.

### The error that deletes everything

```sql
-- blocked has the column customer_id, and NOT the column id
delete from customers
where id in (select id from blocked);
```

It should be an error, but it is not. Since `blocked` does not have `id`, the database uses the `id` of `customers`, which is outside. The condition becomes "id is equal to itself". My 3 rows were deleted.

Always write the name of the table, and the error appears:

```sql
delete from customers c
where exists (select 1 from blocked b where b.customer_id = c.id);
```

### Do it inside a transaction

```sql
begin;
delete from customers c where ... returning c.id, c.name;
-- were they the ones you expected, and in the expected quantity?
rollback;   -- or commit
```

### Delete what has no match

With `not in`, a `NULL` in the list makes the command **delete nothing**. With `not exists`, it deleted the 2 correct rows. Use `not exists` (see `sql-anti-joins-and-optional-joins`).

### What happens to the children

| Foreign key | When you delete the parent |
|---|---|
| nothing written | error, if there are children |
| `on delete cascade` | the children are deleted too |
| `on delete set null` | the children stay, without a parent |

The error is the safest default. Use `cascade` only when the child does not make sense alone, such as the items of an order. Never for customers and invoices.

### A slow `delete`

For each deleted row, the database looks for children in the other tables. And PostgreSQL **does not create** an index on the foreign key by itself. Deleting 500 customers, with 200,000 orders:

| Index on `orders.customer_id` | Time |
|---|---|
| no | 2.2 s |
| yes | 2 ms |

```sql
create index concurrently on orders (customer_id);
```

### Many rows

Delete in blocks, with a `commit` for each one:

```sql
delete from events
where id in (select id from events where created_at < date '2025-01-01' limit 10000);
```

To delete by month, always, divide the table into partitions: removing an entire partition is immediate.

## Trade-offs

- **`delete` does not return the space to the disk right away.** The `vacuum` leaves it free for new rows.
- **`truncate` is immediate,** but deletes everything, and it does not accept `where`.
- **Marking as deleted (`deleted_at`) allows you to undo it,** but all the queries need to remember the filter.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 4, "Inserting, Updating, and Deleting", recipe 4.17, p. 87-89 — doc
- [PostgreSQL Documentation — DELETE (USING clause, self-join warning, standard compatibility)](https://www.postgresql.org/docs/current/sql-delete.html) — doc
- [PostgreSQL Documentation — Subquery Expressions (IN / NOT IN null semantics)](https://www.postgresql.org/docs/current/functions-subquery.html) — doc
- [MySQL Reference Manual — DELETE Statement (multiple-table syntax, ORDER BY/LIMIT restriction)](https://dev.mysql.com/doc/refman/8.4/en/delete.html) — doc
- [Microsoft Learn — DELETE (Transact-SQL) (FROM table_source extension vs. ISO subquery)](https://learn.microsoft.com/en-us/sql/t-sql/statements/delete-transact-sql) — doc
