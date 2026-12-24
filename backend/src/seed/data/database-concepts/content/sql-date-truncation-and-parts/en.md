---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Sales by month look simple: take the month of the date and group. In my test, this mixed January of two years. This lesson shows the difference between `extract` and `date_trunc`, how to filter by day using the index, and what the time zone changes.

## Use Cases

- Group sales by day, week or month.
- Filter the orders of one day in a large table.
- Discover why an order from the 1st appears in the previous month.

## Deep Dive

I ran everything with PostgreSQL 17, with 1 million orders from January 2025 to November 2026.

### `extract` takes a part, `date_trunc` rounds

| Function | For 2026-03-10 | Different values in the table |
|---|---|---|
| `extract(month from created_at)` | 3 | **12** |
| `date_trunc('month', created_at)` | 2026-03-01 | **23** |

With `extract`, "month 1" had 89,279 orders: January 2025 **plus** January 2026. Use `date_trunc` for a chart over time. Use `extract` when you want to join the years, such as "which month sells the most?".

### Filter without losing the index

| Filter for one day | Time |
|---|---|
| `date_trunc('day', created_at) = ...` | 86 ms |
| `created_at::date = '2026-03-10'` | 57 ms |
| `created_at >= '2026-03-10' and created_at < '2026-03-11'` | **1 ms** |

In the first two, the database needs to calculate the function for each row. In the third, the column is alone, and the index is used.

Do not use `between '2026-03-10' and '2026-03-11'`: it includes midnight of the 11th. It counted 1,441 instead of 1,440.

### The time zone changes the month

An order made in Lisbon on April 1, at 00:30:

| Calculation | Month |
|---|---|
| `date_trunc('month', created_at at time zone 'UTC')` | **March** |
| `date_trunc('month', created_at at time zone 'Europe/Lisbon')` | April |

If the server is in UTC and the company is in Lisbon, the sales of the first hour of the day fall on the previous day during summer time. Always write the zone in the reports. Do not depend on the configuration of the connection.

### Weeks at the end of the year

January 1, 2027 is a Friday, and belongs to week **53 of 2026** in the ISO standard:

| Format | Result |
|---|---|
| `to_char(d, 'YYYY-IW')` | **2027-53**, a week that does not exist |
| `to_char(d, 'IYYY-IW')` | 2026-53 |

Use `IYYY` with `IW`. Or group by `date_trunc('week', d)`, which returns the Monday.

### Useful calculations

```sql
-- last day of the month: 2028-02-29
select (date_trunc('month', date '2028-02-10') + interval '1 month - 1 day')::date;

-- blocks of 15 minutes: 10:38 becomes 10:30
select date_bin('15 minutes', timestamp '2026-01-01 10:38', timestamp '2026-01-01');
```

## Trade-offs

- **An index on `date_trunc('month', created_at)` gives an error with `timestamptz`,** because the result depends on the zone of the connection. With the zone as the third argument, PostgreSQL 17 accepted it.
- **A month without sales does not appear** in the `group by` (see `sql-quarter-and-calendar-generation`).
- **`date_trunc` is from PostgreSQL.** SQL Server has `datetrunc` since 2022, and in MySQL it is common to use `date_format`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 9, "Date Manipulation", recipes 9.1, 9.2, 9.3, 9.4, p. 240-255 — doc
- [PostgreSQL Documentation — Date/Time Functions and Operators (EXTRACT, date_trunc, make_date)](https://www.postgresql.org/docs/current/functions-datetime.html) — doc
- [MySQL Reference Manual — Date and Time Functions (EXTRACT, LAST_DAY, DAYOFYEAR)](https://dev.mysql.com/doc/refman/8.4/en/date-and-time-functions.html) — doc
- [Microsoft Learn — DATEPART (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/datepart-transact-sql) — doc
- [Microsoft Learn — EOMONTH (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/eomonth-transact-sql) — doc
