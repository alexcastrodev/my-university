---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

One very high salary makes the average say something that is true for nobody. This lesson shows the median, the percentiles (p95, p99) and how to find strange values, with the care that each one asks for.

## Use Cases

- Describe a typical salary, price or response time.
- Calculate the p95 of an API.
- Find values that look like a typing error.

## Deep Dive

I ran everything with PostgreSQL 17. The salaries: 1000, 1100, 1200, 1200, 1300 and 50000.

### Average, median and mode

```sql
select round(avg(salary))                                      as average,   -- 9300
       percentile_cont(0.5) within group (order by salary)     as median,    -- 1200
       mode()               within group (order by salary)     as mode       -- 1200
from salaries;
```

- **Average:** 9300. Nobody earns anything near that.
- **Median:** the value in the middle. It did not notice the 50000.
- **Mode:** the one that repeats the most. If there is a tie, `mode()` chooses one and does not tell you. To see all of them, use `group by` with `fetch first 1 row with ties`.

### `cont` and `disc`

With an even quantity, there is no value in the middle. For 10 and 20:

| Function | Result |
|---|---|
| `percentile_cont(0.5)` | 15: it calculates between the two |
| `percentile_disc(0.5)` | 10: it returns a value that exists |

Use `cont` for numbers in general, and `disc` when the value must exist, such as a size of shoe.

### Percentiles of response time

```sql
select percentile_cont(array[0.5, 0.95, 0.99]) within group (order by duration_ms)
from requests;
```

p95 = 300 ms means that 95% of the requests took up to 300 ms, and 5% took longer. The average hides these 5%.

### Never calculate the average of medians

| Calculation, for the values 1, 2, 3, 100, 101 | Result |
|---|---|
| median of everything | **3** |
| average of the medians of two groups | **51.25** |

The same is true for p95: you cannot take the average of the p95 of each server, or of each hour. Go back to the original values.

### Find strange values

The rule of "3 standard deviations" found **nothing** in my list. The 50000 is so large that it increases the deviation itself, and hides. The rule of the quartiles does not have this problem:

```sql
select s.salary
from salaries s,
     (select percentile_cont(0.25) within group (order by salary) as q1,
             percentile_cont(0.75) within group (order by salary) as q3
      from salaries) q
where s.salary > q3 + 1.5 * (q3 - q1)
   or s.salary < q1 - 1.5 * (q3 - q1);
```

It returned only the 50000. `q1` and `q3` are the values in the positions of 25% and 75%.

Do not delete what you found. See it first: it can be an error, a fraud or your best customer.

## Trade-offs

- **The median needs to order all the values.** In very large tables, calculate per day and save the necessary counts.
- **`percentile_cont` does not work with `over`** in PostgreSQL. Calculate in a subquery with `group by` and use `join`.
- **MySQL does not have these functions.** The alternative is `row_number()` and taking the row in the middle.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 7, "Working with Numbers", recipes 7.9, 7.10, 7.16, p. 182-187, 197-201 — doc
- [PostgreSQL Documentation — Aggregate Functions (ordered-set aggregates: mode, percentile_cont, percentile_disc)](https://www.postgresql.org/docs/current/functions-aggregate.html) — doc
- [Microsoft Learn — PERCENTILE_CONT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/percentile-cont-transact-sql) — doc
- [MySQL Reference Manual — Aggregate Functions (still no MEDIAN or PERCENTILE_CONT as of 9.x)](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html) — doc
