---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`over (...)` has three parts: which rows form the group, in which order, and **which piece** of the group enters the calculation. This last part has a default that surprises: `last_value()` does not return the last value. This lesson shows how to choose the piece.

## Use Cases

- Compare each person with the average of the department and of the company.
- Smooth a line with the average of the neighbors.
- Get the first and the last value of a group on each row.

## Deep Dive

I ran everything with PostgreSQL 17.

### Several groups in the same query

```sql
select name,
       count(*) over d                      as in_department,
       count(*) over r                      as in_role,
       count(*) over ()                     as in_company,
       salary - round(avg(salary) over d)   as difference_from_average
from employees
window d as (partition by department),
       r as (partition by role);
```

Each `over` is independent. `window` gives a name to it, to not repeat it.

The calculation only sees what passed through the `where`. With `where department = 'TI'`, `count(*) over ()` gave 2, not 4. To compare with the entire company, calculate in a subquery, and filter outside.

### The surprise of `last_value`

Salaries: 90, 100, 120 and 200.

| Row | `last_value(salary) over (order by salary)` | with the complete piece |
|---|---|---|
| 90 | **90** | 200 |
| 100 | **100** | 200 |
| 120 | **120** | 200 |
| 200 | 200 | 200 |

With an `order by`, the default piece goes **from the beginning up to the current row**. The last of this piece is the row itself. Say that you want everything:

```sql
last_value(salary) over (order by salary
  rows between unbounded preceding and unbounded following)
```

Or invert the order and use `first_value`, which does not have this problem.

### Choose the piece

Values of five days: 10, 20, 90, 20, 10. On the 3rd:

| Piece | Average |
|---|---|
| `rows between 2 preceding and current row` | 40 |
| `rows between 1 preceding and 1 following` | 43.3 |
| the same, with `exclude current row` | 20 |

- **The two previous ones and the current one:** for a panel that shows today.
- **One on each side:** for analyzing the past. It does not exist for today, because there is no tomorrow yet.
- **`exclude current row`:** compares a value with the neighbors. 90 against 20 shows that something strange happened that day.

`rows between current row and unbounded following` adds what is still missing: 150, 140, 120, 30, 10.

### The beginning is different

On the 1st day, the "average of 3 days" uses only one. If this can deceive someone, leave it empty:

```sql
case when count(*) over w = 3 then avg(amount) over w end
...
window w as (order by day rows between 2 preceding and current row)
```

### Percentage per group

The window also works on top of a `group by`:

```sql
select department, sum(salary),
       round(100.0 * sum(salary) / sum(sum(salary)) over (), 1) as percentage
from employees
group by department;      -- RH 56.9, TI 43.1
```

## Trade-offs

- **`count(distinct ...) over` does not exist** in PostgreSQL: `DISTINCT is not implemented for window functions`. Use a subquery.
- **Each different order asks for one more sort.** Reuse the same `window` when you can.
- **`rows` counts rows, and `range` looks at values.** See the difference in `sql-running-totals-and-moving-aggregates`.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 12, "Reporting and Reshaping", recipes 12.18, 12.19, p. 420-429 — doc
- [PostgreSQL Documentation — Window Function Calls (frame_clause: ROWS, RANGE, GROUPS, EXCLUDE)](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS) — doc
- [MySQL Reference Manual — Window Function Frame Specification](https://dev.mysql.com/doc/refman/8.4/en/window-functions-frames.html) — doc
- [Microsoft Learn — OVER Clause (Transact-SQL): ROWS or RANGE and its limitations](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql) — doc
- [Microsoft Learn — WINDOW clause (Transact-SQL), SQL Server 2022+](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-window-transact-sql) — doc
