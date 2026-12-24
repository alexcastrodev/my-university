---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You migrated a table, or rewrote a report. Is the result the same? Counting the rows is not enough: I made a copy with 4 differences and the **same** count. This lesson shows a query that finds all of them.

## Use Cases

- Verify a copy or a migration.
- Prove that a rewritten query gives the same result.
- Find which rows changed between two dates.

## Deep Dive

I ran everything with PostgreSQL 17, with 500,000 rows on each side.

### The count deceives

In the copy, I changed a value, deleted a row and repeated another one. The counts: 500,000 and 500,000.

### Compare the two directions

```sql
(select 'only in a' as origin, * from (select * from a except all select * from b) x)
union all
(select 'only in b', * from (select * from b except all select * from a) y)
order by id;
```

```
  origin   | id |    v
-----------+----+---------
 only in b |  5 | x5
 only in a |  9 | x9
 only in a | 77 | x77
 only in b | 77 | changed
```

It took 0.56 s. How to read it: 9 is missing in the copy, 5 is there one more time, and 77 has different values. **No row** means that they are equal.

### `except all`, and not `except`

Without `all`, `except` ignores repetitions. The same comparison found only 3 differences: the repeated row 5 disappeared from the result.

And compare in both directions. `a except all b` alone does not show what is left over in `b`.

### See the columns side by side

When there is a key, `full join` is easier to read:

```sql
select id, a.v as before, b.v as after
from a full join b using (id)
where a.v is distinct from b.v;
```

`is distinct from` is important: with `<>`, a row that exists on only one side gives `NULL` and disappears. Attention: this way did not show the repeated row 5, because the values are equal.

### To prove that a query did not change

```sql
create temp table before as <old query>;
create temp table after  as <new query>;
```

Then compare the two with `except all`. Do this with real data, and not only with ten test rows.

### When the tables are in different databases

Compare a summary per range, and look only at the ranges that are different:

```sql
select id / 10000 as range, count(*), md5(string_agg(a::text, ',' order by id))
from a
group by 1;
```

The text must be produced in the same way on both sides. A date or a decimal with another format changes everything.

## Trade-offs

- **`except` needs the columns in the same order.** Write the names; do not trust `*` in tables with different histories.
- **Leave out the columns that always change,** such as `updated_at`.
- **Decimals calculated with `double` can differ in the last digit.** Round before comparing.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 3, "Working with Multiple Tables", recipe 3.7, p. 44-50 — doc
- [MySQL Reference Manual — Set Operations with UNION, INTERSECT, and EXCEPT](https://dev.mysql.com/doc/refman/8.0/en/set-operations.html) — doc
- [Microsoft Learn — EXCEPT and INTERSECT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/set-operators-except-and-intersect-transact-sql) — doc
- [PostgreSQL Documentation — 7.4. Combining Queries (UNION, INTERSECT, EXCEPT)](https://www.postgresql.org/docs/current/queries-union.html) — doc
- [Oracle Database SQL Language Reference — The UNION [ALL], INTERSECT, MINUS Operators](https://docs.oracle.com/en/database/oracle/oracle-database/26/sqlrf/The-UNION-ALL-INTERSECT-MINUS-Operators.html) — doc
