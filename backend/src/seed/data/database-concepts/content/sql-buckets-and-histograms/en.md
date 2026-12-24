---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"Divide the customers into 4 groups" and "how many orders are there in each price range?" look like the same question, and they are not. The first fixes the **quantity** of rows in each group; the second fixes the **values**. This lesson shows both, with the errors that change the numbers.

## Use Cases

- Separate the 25% of customers that buy the most.
- Draw a chart of how many orders there are per price range.
- Divide work into equal parts.

## Deep Dive

I ran everything with PostgreSQL 17.

### Groups of the same size: `ntile`

```sql
select name, ntile(4) over (order by total desc, id) as quarter
from customers;
```

14 rows in 4 groups gave 4, 4, 3 and 3: the first ones receive the extra row.

**Equal values can be separated.** With grades 10, 9, 9 and 8 in two groups, one 9 stayed in group 1 and the other in group 2. If this defines a prize or a discount, it is unfair. Use a rule by value.

### Ranges of values

The simplest form is `amount / 10 * 10`, with integers: 47 becomes 40. There is one error waiting: `-1 / 10` is **0**, and the negative went to the range of 0 to 9, together with 3. `floor(amount / 10.0) * 10` puts it in -10, which is correct.

### The empty ranges disappear

With `group by`, a range without orders does not appear, and the chart lies: 10 and 40 look like neighbors. Create the ranges first, and join the data:

```sql
select b.i * 10 as bucket,
       count(p.amount) as orders,
       repeat('#', count(p.amount)::int) as chart
from generate_series(0, 5) as b(i)
left join payments p on p.amount >= b.i * 10 and p.amount < b.i * 10 + 10
group by b.i
order by b.i;
```

| bucket | orders | chart |
|---|---|---|
| 0 | 1 | # |
| 10 | 3 | ### |
| 20 | 0 | |
| 30 | 0 | |
| 40 | 1 | # |
| 50 | 1 | # |

The `::int` is mandatory: without it, the error is `function repeat(unknown, bigint) does not exist`.

This form leaves out what is before 0 and after 59. In my data, -1 and 120 were left out. Always compare the sum of the ranges with the total of rows.

### Ranges of different sizes

```sql
select case width_bucket(amount, array[0, 20, 100])
         when 0 then 'negative'
         when 1 then '0 to 19'
         when 2 then '20 to 99'
         else '100 or more'
       end as price_range,
       count(*)
from payments
group by 1;
```

`width_bucket` receives the beginning of each range. Whatever is below the first one receives 0.

### Where each value goes

A value exactly on the limit must be in only one range. Use `>=` at the beginning and `<` at the end. With `between 0 and 10` and `between 10 and 20`, the 10 counts twice.

## Trade-offs

- **`ntile` changes when a new customer arrives.** The group of a person can change without them buying anything.
- **Few ranges hide details, and many show noise.** Begin with 10 to 20.
- **For response times, percentiles say more** (see `sql-median-mode-and-outliers`).

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 12, "Reporting and Reshaping", recipes 12.7, 12.8, 12.9, 12.10, p. 386-394 — doc
- [PostgreSQL Documentation — Window Functions (`ntile`)](https://www.postgresql.org/docs/current/functions-window.html) — doc
- [PostgreSQL Documentation — String Functions (`repeat`, `lpad`)](https://www.postgresql.org/docs/current/functions-string.html) — doc
- [MySQL Reference Manual — Window Function Descriptions (`NTILE`)](https://dev.mysql.com/doc/refman/8.4/en/window-function-descriptions.html) — doc
- [MySQL Reference Manual — String Functions (`REPEAT`, `LPAD`)](https://dev.mysql.com/doc/refman/8.4/en/string-functions.html) — doc
- [SQL Server Documentation — NTILE (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/ntile-transact-sql) — doc
- [SQL Server Documentation — REPLICATE (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/replicate-transact-sql) — doc
