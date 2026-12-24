---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

How old is a person? When does a subscription that began on January 31 end? How many hours does a day have? Calculations with dates have answers that depend on the calendar, and dividing by 365 gets them wrong. This lesson shows the correct calculations and the traps.

## Use Cases

- Calculate age and time in the company.
- Calculate the next due date of a monthly subscription.
- Measure how many days or hours passed.

## Deep Dive

I ran everything with PostgreSQL 17.

### Subtract

| Calculation | Result | Type |
|---|---|---|
| `date '2026-03-01' - date '2026-02-01'` | 28 | integer |
| `timestamp '2026-03-01 10:00' - timestamp '2026-02-01'` | 28 days 10:00:00 | interval |

From January 1 at 23:59 to January 2 at 00:01, only 2 minutes passed:

- subtracting the `timestamp`, there are **0** complete days;
- converting to `date` first, there is **1** day of difference.

Both are correct. "How many times did midnight pass?" and "how many periods of 24 hours?" are different questions.

### Age

Born on 2000-12-25, on the day 2026-12-24:

| Calculation | Result |
|---|---|
| `(today - birth) / 365` | **26**, wrong |
| `extract(year from age(today, birth))` | 25 |

The birthday is tomorrow. The leap years accumulated days, and the division by 365 went ahead.

### Add months

`date '2026-01-31' + interval '1 month'` gives February 28. The database uses the last day when the day does not exist. But the order matters:

| Calculation | Result |
|---|---|
| 01-31 + 1 month + 1 month | **03-28** |
| 01-31 + 2 months | 03-31 |
| 01-31 + 30 (days) | 03-02 |

In a subscription, do not calculate each due date from the previous one: the customer of the 31st becomes the customer of the 28th forever. Save the initial date, and add N months to it.

### One day is not always 24 hours

In Lisbon, the clock went forward on March 29, 2026. Starting from the 28th at noon:

| Calculation | Result |
|---|---|
| `+ interval '1 day'` | the 29th at 12:00 |
| `+ interval '24 hours'` | the 29th at **13:00** |

That day had 23 hours. For "tomorrow at the same time", use `1 day`. For "expires in 24 hours", use `24 hours`. This only happens with `timestamptz`, which knows the time zone.

### Convert an interval into a number

```sql
select extract(epoch from (finished_at - started_at)) / 3600 as hours
from tasks;
```

`extract(epoch ...)` gives the total in seconds. `extract(hour from ...)` takes only the part of the hours: in "2 days 3 hours" it is 3, and not 51.

In the same way, for 63 days, `extract(day from age(...))` returned **4**: it was "2 months and 4 days".

## Trade-offs

- **An index is used in `created_at > now() - interval '7 days'`,** but not in `now() - created_at < interval '7 days'`. Leave the column alone on one side.
- **The people born on February 29** turn a year older on the 28th or on March 1, depending on the country. In PostgreSQL, on 2027-02-28, `age` still gave 2 years to who was born on 2024-02-29.
- **MySQL has `timestampdiff`, and SQL Server, `datediff`.** The second counts changes: from December 31 to January 1 there is 1 "year".

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 8, "Date Arithmetic", recipes 8.1, 8.2, 8.4, 8.5, p. 205-220 — doc
- [PostgreSQL Documentation — Date/Time Functions and Operators (interval arithmetic, age(), EXTRACT, date_add)](https://www.postgresql.org/docs/current/functions-datetime.html) — doc
- [MySQL Reference Manual — Date and Time Functions (DATE_ADD, DATEDIFF, TIMESTAMPDIFF)](https://dev.mysql.com/doc/refman/8.4/en/date-and-time-functions.html) — doc
- [Microsoft Learn — DATEDIFF (Transact-SQL): datepart boundaries crossed](https://learn.microsoft.com/en-us/sql/t-sql/functions/datediff-transact-sql) — doc
- [Microsoft Learn — DATEADD (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/dateadd-transact-sql) — doc
- [Microsoft Learn — DATEDIFF_BIG (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/datediff-big-transact-sql) — doc
