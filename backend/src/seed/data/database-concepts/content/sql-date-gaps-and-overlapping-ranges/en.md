---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"Is the room free from 10:15 to 10:40?" The query that most people write misses part of the conflicts. This lesson shows the correct condition, which fits on two lines, how to make the database itself refuse the conflict, and how to calculate the free times.

## Use Cases

- Prevent two bookings for the same room.
- Find records with overlapping periods.
- Show the free times of a day.

## Deep Dive

I ran everything with PostgreSQL 17. There are three bookings that touch the interval from 10:15 to 10:40: one from 10:00 to 11:00, one from 10:30 to 10:45 and one from 9:00 to 13:00.

### The condition

| Condition | Conflicts found |
|---|---|
| the beginning or the end falls within the request (`between`) | **1 of 3** |
| begins before the end **and** ends after the beginning | 3 of 3 |

The first one does not see the bookings that begin before and end after. The correct one:

```sql
select id from bookings
where room = 1
  and starts_at < timestamp '2026-01-01 10:40'    -- the end of the request
  and ends_at   > timestamp '2026-01-01 10:15';   -- the beginning of the request
```

To find all the conflicts in a table, use the same condition in a `join` of the table with itself, with `a.id < b.id`, to not repeat each pair.

### `<` or `<=`?

A booking that ends at 11:00 and another that begins at 11:00 do not conflict. With `<`, they pass. With `<=`, my test showed one conflict more. For days in a hotel, where the check-out and the check-in are on the same date, the same rule is valid.

### Verifying and inserting is not enough

Two people can verify at the same time, both see that it is free, and both insert. Let the database refuse:

```sql
create extension if not exists btree_gist;

create table bookings (
  room   int,
  period tstzrange,
  exclude using gist (room with =, period with &&)
);
```

```sql
insert into bookings values (1, '[2026-01-01 10:00, 2026-01-01 11:00)');  -- ok
insert into bookings values (1, '[2026-01-01 11:00, 2026-01-01 12:00)');  -- ok, only touches
insert into bookings values (1, '[2026-01-01 10:30, 2026-01-01 10:40)');  -- error
```

The error is `conflicting key value violates exclusion constraint`. The `[` includes the beginning, and the `)` leaves out the end. In the application, handle this error and show "this time has just been taken".

### Total occupied and free times

Adding the durations counted 2h15 for a room that was occupied for 2 hours, because two bookings overlapped. `range_agg` joins the periods: from 10:00 to 12:00.

And the free times are a subtraction:

```sql
select tsmultirange(tsrange('2026-01-01 09:00', '2026-01-01 18:00'))
       - range_agg(tsrange(starts_at, ends_at)) as free
from bookings
where room = 1;
```

The result: 9:00 to 10:00, and 12:00 to 18:00.

## Trade-offs

- **`exclude` needs a GiST index,** which makes each insert a little slower.
- **An empty end means "without an end".** In a range, use `null` on the right side. With two columns, remember to handle the `null`.
- **PostgreSQL 18 has `without overlaps`** in primary keys. MySQL has nothing similar: there, block the row of the room with `select ... for update` before verifying.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 8, "Date Arithmetic", recipe 8.7, p. 231-237; Chapter 9, "Date Manipulation", recipes 9.10, 9.13, p. 293-311 — doc
- [PostgreSQL Documentation — Range Types (daterange, && overlap operator, exclusion constraints)](https://www.postgresql.org/docs/current/rangetypes.html) — doc
- [PostgreSQL Documentation — Date/Time Functions and Operators (OVERLAPS predicate)](https://www.postgresql.org/docs/current/functions-datetime.html) — doc
- [PostgreSQL Documentation — Set Returning Functions (generate_series)](https://www.postgresql.org/docs/current/functions-srf.html) — doc
- [MySQL Reference Manual — Window Function Descriptions (LEAD, LAG)](https://dev.mysql.com/doc/refman/8.4/en/window-function-descriptions.html) — doc
- [Microsoft Learn — LEAD (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/lead-transact-sql) — doc
- [Microsoft Learn — GENERATE_SERIES (Transact-SQL, SQL Server 2022+)](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql) — doc
