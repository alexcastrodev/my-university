---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The database keeps one row per month, and the report wants one **column** per month. This is called pivoting. This lesson shows the simplest form, a function that puts values in the wrong column, and when to leave this to the application.

## Use Cases

- Create a report with the months in the columns.
- Transform a table of "attribute and value" into common columns.
- Decide between pivoting in the database or in the screen.

## Deep Dive

I ran everything with PostgreSQL 17.

### One condition per column

```sql
select store,
       sum(amount) filter (where month = 1) as jan,
       sum(amount) filter (where month = 2) as feb,
       sum(amount)                          as total
from sales
group by store;
```

| store | jan | feb | total |
|---|---|---|---|
| A | 15 | 20 | 35 |
| B | `NULL` | 7 | 7 |

Each column adds only its rows. For zero in the place of `NULL`, use `coalesce(..., 0)`. In MySQL and SQL Server, use `sum(case when month = 1 then amount end)`.

Use `sum`, not `max`: A had two sales in January, 10 and 5, and `max` returned **10**. `max` only serves when there is one single row per cell.

### The month nobody foresaw

When a sale of March arrived, the row of A became 15, 20 and total **36**. The columns do not add up to the total, and there is no error. Keep the `total` column calculated without a filter: it is what shows that something is missing.

### `crosstab` can deceive

The `tablefunc` extension has `crosstab`. With only one argument, it fills from left to right:

| store | jan | feb |
|---|---|---|
| A | 15 | 20 |
| B | **7** | `NULL` |

The 7 of B is from February, and appeared in January. With the second argument, the list of the months, it is correct:

```sql
select * from crosstab(
  'select store, month, sum(amount) from sales group by 1, 2 order by 1, 2',
  'values (1), (2)'
) as (store text, jan bigint, feb bigint);
```

### When the columns are not known

SQL needs to know the columns before running. If they change, for example one per product, there are two good ways out:

- return rows (`store, month, amount`) and let the screen assemble the table;
- return a JSON per row:

```sql
select store, jsonb_object_agg(month, total) as months
from (select store, month, sum(amount) as total from sales group by store, month) x
group by store;
-- A | {"1": 15, "2": 20}
```

Assembling the SQL with text from the user, to create columns, opens the door to SQL injection.

### Attribute and value

```sql
select person_id,
       max(value) filter (where name = 'email') as email,
       max(value) filter (where name = 'phone') as phone
from attributes
group by person_id;
```

Here `max` is correct, if there is a `unique (person_id, name)`.

## Trade-offs

- **Pivot last.** Calculate everything with rows, and transform only at the end.
- **For tables, keep rows.** A column per month in the table asks for an `alter table` every month.
- **Spreadsheets and BI tools already pivot,** and allow the user to change the view.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 12, "Reporting and Reshaping", recipes 12.1, 12.2, p. 369-377 — doc
- [Microsoft Learn — Using PIVOT and UNPIVOT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/from-using-pivot-and-unpivot) — doc
- [PostgreSQL Documentation — tablefunc (crosstab)](https://www.postgresql.org/docs/current/tablefunc.html) — doc
- [PostgreSQL Documentation — Aggregate Expressions (FILTER clause)](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-AGGREGATES) — doc
