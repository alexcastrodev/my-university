---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

An employee has a manager, who is also an employee. A category is inside another category. The same table points to itself. This lesson shows how to create this relationship, how to read one or two levels, and which errors make the director disappear from the report.

## Use Cases

- Show each employee with the name of their manager.
- List categories and subcategories in a menu.
- Discover who does not lead anyone.

## Deep Dive

I ran everything with PostgreSQL 17. Ana leads Bia and Caio, Bia leads Duda, and Duda leads Edu.

### The table

```sql
create table employees (
  id         int primary key,
  name       text not null,
  manager_id int references employees (id),
  check (manager_id <> id)
);

create index on employees (manager_id);
```

Whoever is at the top has an empty `manager_id`. The `check` prevents a person from being their own manager. The index makes "who are the people led by X?" fast, and PostgreSQL does not create it by itself.

### One level

```sql
select e.name, m.name as manager
from employees e
left join employees m on m.id = e.manager_id;
```

The table appears twice, with two names. With a simple `join`, **Ana disappears**, because she does not have a manager.

### Two levels

```sql
select e.name, m.name as manager, d.name as manager_of_manager
from employees e
left join employees m on m.id = e.manager_id
left join employees d on d.id = m.manager_id;
```

Each level asks for one more `join`. For a menu with exactly two levels, this is great. If the depth varies, use recursion (see `sql-recursive-hierarchy-queries`).

### Who does not lead anyone?

| Query | Result |
|---|---|
| `where id not in (select manager_id from employees)` | **nobody** |
| `where not exists (...)` | Caio and Edu |

The first fails because of the empty `manager_id` of Ana. A single `null` in the list makes `not in` return nothing. The correct one:

```sql
select e.name
from employees e
where not exists (select 1 from employees x where x.manager_id = e.id);
```

### How many people does each one lead directly?

```sql
select m.name, count(e.id) as people
from employees m
left join employees e on e.manager_id = m.id
group by m.id, m.name;
```

`count(e.id)`, and not `count(*)`, so that Caio gives 0. Group by the `id`: two people can have the same name.

### Delete someone in the middle

With the simple foreign key, deleting Bia gives an error, because Duda points to her. Decide before: move the people to the manager above, or leave them without a manager (`on delete set null`). Avoid `on delete cascade` here: deleting Ana would delete the entire company.

## Trade-offs

- **The table only keeps the present.** For "who was the manager in March?", you need a table with periods.
- **A person with two managers does not fit.** Then the relationship becomes a separate table.
- **The `check` does not prevent larger cycles,** such as Ana being led by Edu.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 13, "Hierarchical Queries", recipes 13.1, 13.2, p. 436-444 — doc
- [PostgreSQL Documentation — Joins Between Tables (self-join with table aliases)](https://www.postgresql.org/docs/current/tutorial-join.html) — doc
- [MySQL Reference Manual — JOIN Clause](https://dev.mysql.com/doc/refman/8.4/en/join.html) — doc
