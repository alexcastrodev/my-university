---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A month without sales does not appear in the `group by`, because there are no rows to group. The chart joins November to February as if they were neighbors. This lesson shows how to create the days, months and quarters that are missing, with `generate_series`.

## Use Cases

- Show zero in the months without sales.
- Calculate the beginning and the end of a quarter.
- Create a list of due dates.

## Deep Dive

I ran everything with PostgreSQL 17.

### The months that disappear

From October to January, only with `group by`: 2 rows. The calendar first, and the data afterwards:

```sql
select m.month::date, count(o.id) as orders
from generate_series(date '2026-10-01', date '2027-01-01', interval '1 month') as m(month)
left join orders o
       on o.created_at >= m.month
      and o.created_at <  m.month + interval '1 month'
group by m.month
order by m.month;
```

| month | orders |
|---|---|
| 2026-10-01 | 44700 |
| 2026-11-01 | 36641 |
| 2026-12-01 | **0** |
| 2027-01-01 | **0** |

Two care points:

- count `o.id`, and not `*`, which would count 1 in the empty months;
- a filter on the orders goes in the `on`. In the `where`, it removes the empty months again.

### Do not begin on the 31st

```sql
select g::date
from generate_series(date '2026-01-31', date '2026-05-31', interval '1 month') as g;
-- 01-31, 02-28, 03-28, 04-28, 05-28
```

Each value is calculated from the previous one, and after February the 31 becomes 28. For due dates, multiply starting from the initial date:

```sql
select (date '2026-01-31' + i * interval '1 month')::date
from generate_series(0, 4) as i;
-- 01-31, 02-28, 03-31, 04-30, 05-31
```

### Quarters

For 2026-12-24:

| Calculation | Result |
|---|---|
| `extract(quarter from d)` | 4 |
| `date_trunc('quarter', d)` | 2026-10-01 |
| `date_trunc('quarter', d) + interval '3 months'` | 2027-01-01 |
| `to_char(d, 'YYYY-"Q"Q')` | 2026-Q4 |

To filter a quarter, use the beginning of this one and the beginning of the next:

```sql
where created_at >= date_trunc('quarter', date '2026-12-24')
  and created_at <  date_trunc('quarter', date '2026-12-24') + interval '3 months'
```

With "up to December 31", whatever happened during the 31st can be left out, because `'2026-12-31'` means midnight.

From the year and the number of the quarter, the first day is `make_date(2026, (3 - 1) * 3 + 1, 1)`: July 1.

### The type of the result

`generate_series` with `date` returns `timestamp with time zone`. Convert with `::date`, to not carry a time zone without noticing.

### If you use it often, save it

A table with one row per day, with month, quarter, holiday and fiscal year, makes the queries shorter and gives everyone the same rule (see `sql-business-day-calculations`).

## Trade-offs

- **Many companies have a fiscal year that does not begin in January.** `quarter` does not know this. Put it in the calendar table.
- **For an hour-by-hour chart of one year, there are 8,760 rows.** Create only the interval that the screen shows.
- **In MySQL, use a recursive `with`.** SQL Server 2022 has `generate_series` only for numbers: add them to a date with `dateadd`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 9, "Date Manipulation", recipes 9.7, 9.8, 9.9, p. 268-293 — doc
- [PostgreSQL Documentation — Set Returning Functions (generate_series)](https://www.postgresql.org/docs/current/functions-srf.html) — doc
- [MySQL Reference Manual — WITH (Common Table Expressions), recursive date series and cte_max_recursion_depth](https://dev.mysql.com/doc/refman/8.4/en/with.html) — doc
- [Microsoft Learn — GENERATE_SERIES (Transact-SQL), SQL Server 2022+](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql) — doc
