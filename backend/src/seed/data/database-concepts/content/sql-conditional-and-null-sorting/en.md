---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`ORDER BY` can order by any calculation, not only by a column. This lesson shows how to choose the place of the empty values, how to use an order of your own, such as "urgent first", and two surprises: numbers saved as text and names with accents.

## Use Cases

- Show the best grades first, without the empty ones at the top.
- Order tasks by priority.
- Discover why `10` comes before `9`.

## Deep Dive

I ran everything with PostgreSQL 17.

### Empty values go to the top

```sql
select name from students order by grade desc;
-- Bia (NULL), Zeca (NULL), Ana, Élio, caio

select name from students order by grade desc nulls last;
-- Ana, Élio, caio, Bia, Zeca
```

In PostgreSQL, `NULL` counts as the **largest** value. This is why it appears first with `desc`. In MySQL and SQL Server, it counts as the smallest. If you need the same result in all of them:

```sql
order by case when grade is null then 1 else 0 end, grade desc
```

### An order of your own

```sql
select name
from tickets
order by case status
           when 'urgent' then 1
           when 'open'   then 2
           else 3
         end,
         name;
```

The `case` transforms each status into a number, and the database orders by it. If the same order appears in several queries, save the number in a table of statuses.

### Numbers saved as text

| Order | Result |
|---|---|
| `order by v` (text) | `10`, `2`, `9` |
| `order by v::int` | `2`, `9`, `10` |

Text is compared letter by letter, and `1` comes before `2`. The correct solution is to change the type of the column.

### Accents and uppercase

| Order | Result |
|---|---|
| `order by name` | Ana, Bia, caio, Élio, Zeca |
| `order by name collate "C"` | Ana, Bia, Zeca, caio, Élio |

The rule is called a **collation**. `"C"` compares only the codes: first the uppercase, then the lowercase, then the accents. It is faster, and bad for people to read. If a list came out strange in only one environment, compare the collation of the two databases.

### The index must have the same order

I created the index `(score desc nulls last)` and asked for the 5 best:

| Query | Plan |
|---|---|
| `order by score desc nulls last limit 5` | reads the index and stops |
| `order by score desc limit 5` | reads the whole table and orders |

It was a detail in the text, and the second one did not use the index.

## Trade-offs

- **Ordering by an expression does not use a common index.** Create an index on the same expression if the table is large.
- **Never build `ORDER BY` with text that comes from the user.** Parameters do not work there. Choose from a list of permitted columns.
- **Do not order in a subquery or in a view.** Only the last `ORDER BY` is guaranteed.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 2, "Sorting Query Results", recipes 2.5-2.6, p. 21-27 — doc
- [PostgreSQL Documentation — ORDER BY Clause (NULLS FIRST/LAST, added in 8.3)](https://www.postgresql.org/docs/current/queries-order.html) — doc
- [MySQL Reference Manual — Working with NULL Values](https://dev.mysql.com/doc/refman/8.4/en/null-values.html) — doc
- [SQL Server Documentation — ORDER BY Clause (no native NULLS FIRST/LAST; CASE-based conditional sort example)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-order-by-clause-transact-sql) — doc
