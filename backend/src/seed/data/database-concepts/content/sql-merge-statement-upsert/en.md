---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"If it exists, update; if not, insert." Doing this with a `select` followed by an `insert` fails when two requests arrive together. PostgreSQL has two commands for this, `ON CONFLICT` and `MERGE`, and only one of them is safe with simultaneous requests. I tested both.

## Use Cases

- Add to the stock or to a cart.
- Receive the same message twice without duplicating.
- Synchronize a table with a file that arrived.

## Deep Dive

I ran everything with PostgreSQL 17.

### `ON CONFLICT`

```sql
insert into stock (sku, quantity)
values ('pen', 5)
on conflict (sku) do update
  set quantity = stock.quantity + excluded.quantity
returning *;
```

`excluded` is the row that you tried to insert. `stock` is the one that already exists. The column must have a `primary key` or `unique`.

If there is nothing to update, use `do nothing`. Attention: in this case, `returning` returns **no row** when it already existed.

### `MERGE`

```sql
merge into stock s
using incoming i on s.sku = i.sku
when matched and i.quantity = 0 then delete
when matched then update set quantity = i.quantity
when not matched and i.quantity > 0 then
  insert (sku, quantity) values (i.sku, i.quantity)
returning merge_action(), s.sku, s.quantity;
```

It is for synchronizing: it inserts, updates and deletes in a single command. `merge_action()`, from version 17 on, tells what was done with each row.

### With 8 connections at the same time

They inserted, updated and deleted the same 30 keys, for 5 seconds:

| Way | Duplicate key errors |
|---|---|
| `on conflict do update` | **none**, in 69,575 transactions |
| `merge` | **yes**: 7 of the 8 connections stopped |
| `if not exists (select ...) then insert` | **yes**: 7 of the 8 connections stopped |

`MERGE` looks first and inserts afterwards. Between the two moments, another connection can insert the same key. `ON CONFLICT` was made for this case.

### Which one to use

| Situation | Command |
|---|---|
| several requests can use the same key | `on conflict` |
| one process loads a file, alone | `merge` |
| it must also delete | `merge` |

### Three details of `ON CONFLICT`

- **The same key twice in the command** gives an error: `cannot affect row a second time`. Group before inserting.
- **It consumes numbers of the `id`** even when it only updates. In my test, ids 1 and 3 existed, and not 2. This is normal.
- **To not write without need,** add `where stock.quantity <> excluded.quantity`. If nothing changed, the row is not touched, and `returning` comes empty.

### In other databases

MySQL uses `insert ... on duplicate key update`. SQL Server and Oracle have `merge`; in SQL Server, use `with (holdlock)` when there are simultaneous requests.

## Trade-offs

- **`do nothing` hides errors.** If a repeated key is a problem, leave the error to happen.
- **For large files,** load everything into a temporary table with `copy` and then do a single command.
- **`set q = q + 1` is not repeatable.** If the same message arrives twice, it adds twice. Save the id of the message in a `unique` column.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 4, "Inserting, Updating, and Deleting", recipe 4.11 "Merging Records", p. 80-82 — doc
- [PostgreSQL Documentation — MERGE](https://www.postgresql.org/docs/current/sql-merge.html) — doc
- [PostgreSQL 15 Release Notes — Add SQL MERGE command](https://www.postgresql.org/docs/15/release-15.html) — doc
- [MySQL Reference Manual — INSERT ... ON DUPLICATE KEY UPDATE Statement](https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html) — doc
- [Microsoft Learn — MERGE (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/statements/merge-transact-sql) — doc
