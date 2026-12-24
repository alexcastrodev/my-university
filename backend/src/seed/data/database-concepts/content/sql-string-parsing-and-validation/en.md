---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Data that comes from files and forms has phones with dashes, numbers with letters and dates that do not exist. A single bad row stops the whole import. This lesson shows how to clean text and how to discover the bad rows **before** converting.

## Use Cases

- Leave only the digits of a phone number.
- Import a CSV without stopping at the first error.
- Discover why two equal names do not match.

## Deep Dive

I ran everything with PostgreSQL 17.

### Leave only the digits

```sql
select regexp_replace('+351 912-345-678', '[^0-9]', '', 'g');   -- 351912345678
```

The `'g'` means "all of them". Without it, only the first is removed: `a1b2` became `1b2`, not `12`.

### Is it a number?

`select '12a'::int` gives an error, and stops the whole command. Since PostgreSQL 16, you can ask first:

| Text | `~ '^[0-9]+$'` | `pg_input_is_valid(v, 'integer')` |
|---|---|---|
| `12` | yes | yes |
| `-5` | **no** | yes |
| `' 12 '` | **no** | yes |
| `99999999999` | **yes** | no, it does not fit |
| empty | no | no |

The regular expression answers "does it only have digits?". The function answers "does the conversion work?". For importing, you want the second.

It also works for dates:

```sql
select pg_input_is_valid('2026-02-30', 'date');                    -- false
select (pg_input_error_info('2026-02-30', 'date')).message;
-- date/time field value out of range: "2026-02-30"
```

### Import without stopping

Load everything as `text` into an intermediate table. Then separate:

```sql
insert into orders (amount, day)
select amount::numeric, day::date
from raw_orders
where pg_input_is_valid(amount, 'numeric')
  and pg_input_is_valid(day, 'date');

select * from raw_orders
where not pg_input_is_valid(amount, 'numeric')
   or not pg_input_is_valid(day, 'date');      -- show these to whoever sent the file
```

An empty (`null`) value makes the function return `null`, and the row appears in neither of the two. Treat it separately.

### Clean before saving

```sql
select nullif(trim(name), '')  as name,      -- only spaces becomes null
       lower(trim(email))      as email
from raw_customers;
```

### Equal names that do not match

`José` can be written in two ways in Unicode: the `é` as one character, or as `e` plus an accent. On the screen they are identical, but the comparison gave **false**, with lengths 4 and 5. Files from a Mac can bring the second form. Use `normalize(name)` before saving.

### Extract a part

```sql
select substring('Order 123 from Ana' from '[0-9]+');   -- 123
select split_part('ABC-2026-77', '-', 2);               -- 2026
```

## Trade-offs

- **Validate also in the application,** to answer well to the user. The database is the last protection, with `check` and the correct types.
- **Save the phone clean, and format it on the screen.** Searching by formatted text does not find variations.
- **Do not validate e-mails with a giant expression.** Verify that there is an `@`, and send a confirmation message.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 6, "Working with Strings", recipes 6.4, 6.5, 6.13, p. 110-116, 147-153 — doc
- [PostgreSQL Documentation — String Functions and Operators (translate, regexp_replace)](https://www.postgresql.org/docs/current/functions-string.html) — doc
- [PostgreSQL Documentation — Pattern Matching (POSIX regular expressions, `~`, regexp_like)](https://www.postgresql.org/docs/current/functions-matching.html) — doc
- [PostgreSQL Documentation — System Information Functions (pg_input_is_valid, pg_input_error_info)](https://www.postgresql.org/docs/current/functions-info.html) — doc
- [MySQL Reference Manual — Regular Expressions (REGEXP_LIKE, REGEXP_REPLACE, ICU engine)](https://dev.mysql.com/doc/refman/8.4/en/regexp.html) — doc
- [Microsoft Learn — TRANSLATE (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/translate-transact-sql) — doc
- [Microsoft Learn — ISNUMERIC (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/isnumeric-transact-sql) — doc
- [Microsoft Learn — Regular Expressions Functions (Transact-SQL), SQL Server 2025](https://learn.microsoft.com/en-us/sql/t-sql/functions/regular-expressions-functions-transact-sql) — doc
