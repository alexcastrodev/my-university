---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The bank says that there were 3 payments. Your system also has 3. Are they the same? `FULL JOIN` puts the two lists side by side and shows what is missing in each one. This lesson assembles this comparison and shows the care with filters and `NULL`.

## Use Cases

- Compare the statement of the bank with your system.
- Compare the stock of two systems.
- Find what is missing on **either** side.

## Deep Dive

I ran everything with PostgreSQL 17.

### Which `join` shows what

| | Only on the left | In both | Only on the right |
|---|---|---|---|
| `join` | | yes | |
| `left join` | yes | yes | |
| `full join` | yes | yes | yes |

### The comparison

```sql
select coalesce(b.ref, s.ref) as ref,
       b.amount as bank,
       s.amount as system,
       case
         when b.id is null then 'missing in the bank'
         when s.id is null then 'missing in the system'
         when b.amount <> s.amount then 'different amount'
         else 'ok'
       end as situation
from bank b
full join system_payments s on s.ref = b.ref
order by ref;
```

| ref | bank | system | situation |
|---|---|---|---|
| a | 10 | 10 | ok |
| b | 20 | 25 | different amount |
| c | `NULL` | 30 | missing in the bank |
| d | 40 | `NULL` | missing in the system |

Three details:

- **`coalesce` in the key:** without it, `ref` comes out empty in the rows that exist on only one side.
- **To know who is missing, test the `id`,** which is never `NULL` in a row that exists. If you test a column that can be empty, you confuse "the row does not exist" with "the value is empty".
- **Only the problems:** `where b.amount is distinct from s.amount`. With `<>`, the missing rows disappear, because one side is `NULL`.

### A `where` can undo everything

```sql
from bank b full join system_payments s on s.ref = b.ref
where b.amount > 5      -- removes everything that is missing in the bank
```

To compare only one month, filter **before**, in each table:

```sql
from (select * from bank            where day >= date '2026-01-01') b
full join (select * from system_payments where day >= date '2026-01-01') s on s.ref = b.ref
```

### Rows without a reference

Two rows with `ref` equal to `NULL` do not match, because `NULL = NULL` is not true. In my test, each one appeared alone, as missing on the other side. This is correct: they need to be looked at by a person.

### Limits

- In PostgreSQL, the condition must use `=`. With `<`, it gives the error `FULL JOIN is only supported with merge-joinable or hash-joinable join conditions`.
- MySQL does not have `full join`. Do a `left join`, and add with `union all` what exists only on the right.

## Trade-offs

- **The key must be unique on both sides.** With a repeated `ref`, the rows multiply.
- **For more than two lists,** `union all` with a column of origin and a `group by` is simpler.
- **If you only want to know if the tables are equal,** see `sql-comparing-two-tables-for-equality`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 3, "Working with Multiple Tables", recipe 3.11, p. 60-63 — doc
- [PostgreSQL Documentation — Joined Tables (FULL [OUTER] JOIN)](https://www.postgresql.org/docs/current/queries-table-expressions.html) — doc
- [MySQL Reference Manual — JOIN Clause (no native FULL OUTER JOIN)](https://dev.mysql.com/doc/refman/8.0/en/join.html) — doc
- [Oracle Database SQL Language Reference — Joins (ANSI outer join syntax since Oracle 9i)](https://docs.oracle.com/en/database/oracle/oracle-database/23/sqlrf/SELECT.html) — doc
