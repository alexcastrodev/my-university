---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"Everyone who is below Ana, at any level." You do not know how many `join` to write. A recursive query repeats the same step until there is nobody else. This lesson shows how to read the tree downwards and upwards, and how to avoid a query that never ends.

## Use Cases

- List a whole team, with the managers of managers.
- Show the path "Home > Books > Novels".
- Add the sales of a category with all its subcategories.

## Deep Dive

I ran everything with PostgreSQL 17. Ana leads Bia and Caio, Bia leads Duda, and Duda leads Edu.

### Downwards

```sql
with recursive tree as (
  select id, name, 1 as level, name::text as path
  from employees
  where manager_id is null              -- 1. where to begin

  union all

  select e.id, e.name, t.level + 1, t.path || ' > ' || e.name
  from employees e
  join tree t on e.manager_id = t.id    -- 2. how to find the next ones
)
select level, path from tree order by path;
```

| level | path |
|---|---|
| 1 | Ana |
| 2 | Ana > Bia |
| 3 | Ana > Bia > Duda |
| 4 | Ana > Bia > Duda > Edu |
| 2 | Ana > Caio |

The first part runs once. The second runs several times, always with the rows that the previous step found, and stops when none appears. `order by path` puts each person below their manager. The `level` helps to indent on the screen.

### Upwards

To discover the path of Edu up to the top, begin with him and invert the `join`:

```sql
with recursive up as (
  select id, name, manager_id from employees where name = 'Edu'
  union all
  select e.id, e.name, e.manager_id
  from employees e
  join up on e.id = up.manager_id
)
select name from up;          -- Edu, Duda, Bia, Ana
```

### Total of each one, with everyone below

```sql
with recursive below as (
  select id as root, id from employees
  union all
  select b.root, e.id from employees e join below b on e.manager_id = b.id
)
select root, count(*) - 1 as people from below group by root;
-- Ana 4, Bia 2, Duda 1, Caio 0, Edu 0
```

### The query that never ends

I put Edu as the manager of Ana, by mistake. The query began to go around in circles, and only stopped because I had a limit of 3 seconds. Without it, it would continue, using memory and disk. The protection, since PostgreSQL 14:

```sql
with recursive tree as (
  select id, name from employees where id = 1
  union all
  select e.id, e.name from employees e join tree t on e.manager_id = t.id
) cycle id set is_cycle using visited
select name, is_cycle from tree;
```

It stops when it finds a repeated `id`, and marks the row. If you only need the `id`, exchanging `union all` for `union` also stops, because the repeated rows are discarded. With `level` or `path` in the query this does not work: each turn creates a different row.

Prevent it at the source: before changing a manager, go up from the new manager, and refuse if you find the person themselves.

### The index

In a tree of 200,000 people, a branch with 11,111:

| Index on `manager_id` | Time |
|---|---|
| no | 39 ms |
| yes | 4.5 ms |

## Trade-offs

- **For a tree that is read a lot and changes little,** save the path in a column, with the `ltree` extension.
- **Put a limit in production:** a `statement_timeout`, or `where t.level < 50` in the second part.
- **Do not do this in the application, one query per level.** Each one goes through the network.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 13, "Hierarchical Queries", recipes 13.3, 13.4, 13.5, p. 444-458 — doc
- [PostgreSQL Documentation — WITH Queries (Common Table Expressions), including SEARCH and CYCLE](https://www.postgresql.org/docs/current/queries-with.html) — doc
- [MySQL Reference Manual — WITH (Common Table Expressions) and cte_max_recursion_depth](https://dev.mysql.com/doc/refman/8.4/en/with.html) — doc
- [Microsoft Learn — WITH common_table_expression (Transact-SQL), recursive CTE guidelines and MAXRECURSION](https://learn.microsoft.com/en-us/sql/t-sql/queries/with-common-table-expression-transact-sql) — doc
