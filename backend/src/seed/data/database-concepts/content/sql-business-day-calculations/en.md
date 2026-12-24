---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"Delivery in 3 business days" depends on weekends and on holidays, and the database does not know the holidays. This lesson shows how to count business days, how to add them to a date, and why a calendar table solves the problem better than a formula.

## Use Cases

- Calculate a deadline in business days.
- Count how many business days there are between two dates.
- Measure the time of service without weekends.

## Deep Dive

I ran everything with PostgreSQL 17.

### Count

Create one row for each day, and remove the ones that do not count:

```sql
select count(*)
from generate_series(date '2026-12-21', date '2027-01-03', interval '1 day') as g(day)
where extract(isodow from g.day) < 6
  and not exists (select 1 from holidays h where h.day = g.day);
```

From December 21 to January 3 there are 14 days, 10 from Monday to Friday, and **8** business days, because of December 25 and January 1.

`isodow` goes from 1 (Monday) to 7 (Sunday). With `dow`, Sunday is **0**, and `dow < 6` would count Sundays as business days.

### Do not subtract the holidays at the end

The formula "weekdays minus holidays" is tempting. My table also had December 27, which is a Sunday. The calculation would give 10 - 3 = 7, removing a day that was already out. The query above does not have this problem, because it looks at each day only once.

### A calendar table

For adding business days, and for being used by everyone, prepare the answer:

```sql
create table calendar (
  day         date primary key,
  is_business boolean not null,
  number      int              -- business days accumulated up to here
);

insert into calendar (day, is_business)
select g.day::date,
       extract(isodow from g.day) < 6
         and not exists (select 1 from holidays h where h.day = g.day)
from generate_series(date '2020-01-01', date '2030-12-31', interval '1 day') as g(day);

update calendar c set number = x.number
from (select day, sum(is_business::int) over (order by day) as number from calendar) x
where x.day = c.day;
```

Eleven years occupy 4,018 rows and 648 kB. Now, "3 business days after December 24" is a search:

```sql
select min(day) from calendar
where is_business
  and number = (select number from calendar where day = date '2026-12-24') + 3;
-- 2026-12-30
```

The 25th is a holiday, 26 and 27 are the weekend, and the count is 28, 29 and 30. Between two dates, subtract the two values of `number`.

### Before writing, decide

- Does the first day count? In "between two dates", say whether it includes the beginning and the end.
- What if the request arrives on Friday at 19h? Many contracts consider the next business day.
- Whose holidays? They change by country, state and city. If necessary, include a column `region` in the key.
- In which time zone does the day end?

## Trade-offs

- **The table ends.** In 2031, the search returns nothing, without an error. Create an alert for when less than one year remains.
- **Holidays change by law.** When you update one, recalculate `number`.
- **For deadlines already promised, save the final date** in the order. A new holiday must not change what the customer read.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 8, "Date Arithmetic", recipes 8.3, 8.6, p. 210-215, 220-231 — doc
- [PostgreSQL Documentation — Date/Time Functions and Operators (`extract`, `dow` vs `isodow`)](https://www.postgresql.org/docs/current/functions-datetime.html) — doc
- [PostgreSQL Documentation — Set Returning Functions (`generate_series`)](https://www.postgresql.org/docs/current/functions-srf.html) — doc
- [MySQL Reference Manual — Date and Time Functions (`WEEKDAY`, `DAYOFWEEK`, `DAYNAME`)](https://dev.mysql.com/doc/refman/8.4/en/date-and-time-functions.html) — doc
- [Microsoft Learn — SET DATEFIRST (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/statements/set-datefirst-transact-sql) — doc
- [Microsoft Learn — DATEPART (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/datepart-transact-sql) — doc
- [Microsoft Learn — GENERATE_SERIES (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql) — doc
