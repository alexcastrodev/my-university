---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Which invoice numbers are missing? How many days in a row did the user log in? When did each visit to the site begin and end? They are the same problem: find **sequences** and **gaps**. This lesson shows the two techniques that solve almost all the cases.

## Use Cases

- Find missing numbers in a sequence.
- Count consecutive days of use.
- Separate the clicks of a person into visits.

## Deep Dive

I ran everything with PostgreSQL 17. The numbers: 1, 2, 3, 5, 6, 7, 8, 12, 20, 21.

### Sequences: number minus position

```sql
select min(n) as first, max(n) as last, count(*) as size
from (
  select n, n - row_number() over (order by n) as grp
  from invoices
) x
group by grp
order by first;
```

| n | position | n - position |
|---|---|---|
| 1, 2, 3 | 1, 2, 3 | 0 |
| 5, 6, 7, 8 | 4, 5, 6, 7 | 1 |
| 12 | 8 | 4 |

While the numbers are followed, the two columns increase together, and the difference does not change. When there is a gap, it changes. The result: 1 to 3, 5 to 8, 12 to 12, 20 to 21.

### Gaps: look at the next one

```sql
select n + 1 as missing_from, next - 1 as missing_to
from (select n, lead(n) over (order by n) as next from invoices) x
where next > n + 1;
```

It returned 4 to 4, 9 to 11 and 13 to 19.

### Repeated numbers break the calculation

I inserted another 6. The query began to say "from 1 to 8" and "from 5 to 6", which is wrong, and without an error. Exchange `row_number()` for `dense_rank()`, which gives the same position to equal values.

### Days in a row

With dates, it is the same calculation:

```sql
select user_name, min(day), max(day), count(*) as days
from (
  select user_name, day,
         day - (row_number() over (partition by user_name order by day))::int as grp
  from logins
) x
group by user_name, grp;
```

Ana: January 30 to February 1, **3 days**, and February 5 alone. The change of month does not get in the way. If the person logs in several times a day, remove the repetitions first, with `select distinct`.

### Visits: mark where a new one begins

Here there is no exact "next one". The rule is: more than 30 minutes without a click begins another visit.

```sql
select user_name, session, min(at), max(at), count(*)
from (
  select *, sum(is_new) over (partition by user_name order by at) as session
  from (
    select *,
           case when at - lag(at) over (partition by user_name order by at) <= interval '30 minutes'
                then 0 else 1 end as is_new
    from events
  ) a
) b
group by user_name, session;
```

The inside marks 1 at each beginning, and `sum` transforms this into a number of visit. This second technique works for any rule: change of status, of price, of place.

### A gap is not always a deletion

The `serial` and `identity` columns **skip** numbers. In my test, an insert refused by `on conflict` used number 2, and the rows were 1 and 3. If the law requires invoices without gaps, do not use a sequence: use a table with the last number, updated in the same transaction.

## Trade-offs

- **These queries read and order the whole table.** An index on `(user_name, day)` helps.
- **The query of the gaps does not see what is missing before the first nor after the last one.** For this, compare with `generate_series`.
- **For visits in large volumes,** calculate once a day and save.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 10, "Working with Ranges", recipes 10.1, 10.3, 10.5, p. 313-317, 323-333 — doc
- [PostgreSQL Documentation — Set Returning Functions (generate_series)](https://www.postgresql.org/docs/current/functions-srf.html) — doc
- [PostgreSQL Documentation — Window Function Calls (default RANGE frame, peer rows)](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS) — doc
- [MySQL Reference Manual — WITH (Common Table Expressions, recursion and cte_max_recursion_depth)](https://dev.mysql.com/doc/refman/8.4/en/with.html) — doc
- [MySQL Reference Manual — Out-of-Range and Overflow Handling (unsigned subtraction)](https://dev.mysql.com/doc/refman/8.4/en/out-of-range-and-overflow.html) — doc
- [Microsoft Learn — GENERATE_SERIES (Transact-SQL, SQL Server 2022+)](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql) — doc
- [Microsoft Learn — OVER Clause (Transact-SQL, ROWS/RANGE default frame)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql) — doc
