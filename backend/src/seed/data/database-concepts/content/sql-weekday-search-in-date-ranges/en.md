---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"All the Fridays of the month", "the last Friday" and "which day of the week sells the most?" use the number of the day of the week. Each function numbers it in a different way, and comparing by the name can find nothing. This lesson shows the safe forms.

## Use Cases

- List all the Fridays of a month.
- Find the 4th Friday of November.
- Compare sales per day of the week without being unfair.

## Deep Dive

I ran everything with PostgreSQL 17.

### What is the number of Sunday?

| Function | Monday | Sunday |
|---|---|---|
| `extract(isodow from d)` | 1 | **7** |
| `extract(dow from d)` | 1 | **0** |
| `to_char(d, 'D')` | 2 | **1** |

Choose `isodow` and use only it. "Weekend" becomes `isodow >= 6`.

### Do not compare by the name

`to_char(date '2026-12-25', 'Day') = 'Friday'` is **false**. The function fills the name with spaces up to 9 characters. `'FMDay'` removes them. Even so, prefer the number: it does not depend on the language.

### List

```sql
select d::date
from generate_series(date '2026-12-01', date '2026-12-31', interval '1 day') as d
where extract(isodow from d) = 5;
```

It returned the 4th, 11th, 18th and 25th.

### First, last and Nth

```sql
-- first and last Friday of December 2026 (5 = Friday in isodow)
select date '2026-12-01' + (5 - extract(isodow from date '2026-12-01')::int + 7) % 7 as first,
       date '2026-12-31' - (extract(isodow from date '2026-12-31')::int - 5 + 7) % 7 as last;
-- 2026-12-04 and 2026-12-25
```

For the 4th Friday, take the first and add 21 days: November 27, 2026. For the 5th, verify if it is still in the same month.

### Which day sells the most?

I created orders at a constant rhythm, one every 3 minutes, in January 2025:

| Day | Total |
|---|---|
| Monday | 1920 |
| Wednesday | **2400** |
| Friday | **2400** |

It looks like Wednesday sells 25% more. It does not: that month had **5** Wednesdays and 4 Mondays. Compare the average per day:

```sql
select extract(isodow from created_at) as weekday,
       count(*) as total,
       count(*) / count(distinct created_at::date) as average_per_day
from orders
where created_at >= '2025-01-01' and created_at < '2025-02-01'
group by 1
order by 1;
```

All of them give 480. A day without any order does not enter this count: if that happens, use a calendar (see `sql-quarter-and-calendar-generation`).

## Trade-offs

- **The filter by day of the week does not use a common index.** Filter also by period. All the Fridays took 39 ms, and only those of one month, 2.5 ms.
- **The day of the week depends on the time zone** when the column is `timestamptz`.
- **In MySQL, `dayofweek` begins on Sunday with 1, and `weekday` on Monday with 0.** In SQL Server, the number depends on `datefirst`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 9, "Date Manipulation", recipes 9.5, 9.6, p. 255-268 — doc
- [PostgreSQL Documentation — Date/Time Functions and Operators (EXTRACT: dow, isodow)](https://www.postgresql.org/docs/current/functions-datetime.html) — doc
- [MySQL Reference Manual — Date and Time Functions (DAYOFWEEK, WEEKDAY)](https://dev.mysql.com/doc/refman/8.4/en/date-and-time-functions.html) — doc
- [Microsoft Learn — DATEPART (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/datepart-transact-sql) — doc
- [Microsoft Learn — SET DATEFIRST (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/statements/set-datefirst-transact-sql) — doc
