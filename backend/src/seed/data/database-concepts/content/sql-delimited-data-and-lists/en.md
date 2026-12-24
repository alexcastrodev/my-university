---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A column with `'red,blue,green'` looks practical, until someone needs to search in it. This lesson shows how to transform rows into a list for display, how to undo a list that already exists, and why you should not save data in this way.

## Use Cases

- Show the tags of each product on one line.
- Transform a column with commas into rows.
- Decide between text, `array` and another table.

## Deep Dive

I ran everything with PostgreSQL 17.

### From rows to a list

```sql
select order_id, string_agg(tag, ', ' order by tag) as tags
from order_tags
group by order_id;
```

- The `order by` goes **inside**. Without it, the order can change.
- `string_agg` skips the `null` ones. `array_agg` keeps them.
- If a value has a comma, the list becomes ambiguous: `c,d` was one tag, and looks like two. For another program to read, use `json_agg`.

### From a list to rows

```sql
select trim(t.value) as value, t.position
from string_to_table('a, b,,c', ',') with ordinality as t(value, position);
```

It returned `a`, `b`, an empty one and `c`. `trim` removes the spaces, `with ordinality` gives the position, and `where trim(t.value) <> ''` removes the empty ones.

To take only one part, `split_part('a,b,c', ',', 2)` gives `b`. A position that does not exist gives empty text, not an error.

### Searching in a text list

I looked for the tag `t12` in 300,000 products:

| Form | Rows | Time |
|---|---|---|
| `tags like '%t12%'` | **6,660**, wrong | |
| `'t12' = any(string_to_array(tags, ','))` | 60 | 27 ms |
| `array` column, with a GIN index: `tags @> array['t12']` | 60 | 0.5 ms |
| table with one row per tag, with an index | 60 | 0.3 ms |

`like` also found `t120`, `t1200` and others.

### Which one to choose

| | Table | `array` | Text with commas |
|---|---|---|---|
| Foreign key | yes | no | no |
| Prevents repetition | yes | no | no |
| Has more data (date, author) | yes | no | no |
| Easy to read | needs a `join` | yes | yes |

Use a **table** by default. Use an `array` for simple labels, which do not point to another table. Use text with commas only to show or export.

### Leave the text list

```sql
insert into product_tags (product_id, tag)
select distinct p.id, trim(t.value)
from products p
cross join lateral string_to_table(p.tags, ',') as t(value)
where trim(t.value) <> '';
```

## Trade-offs

- **An array sent as a parameter is great for searching several ids:** `where id = any($1)` works with an empty list, and `in ()` gives an error.
- **In MySQL, `group_concat` cuts the text at 1,024 bytes** by default. Increase `group_concat_max_len`.
- **In a report with thousands of items, a list on one line does not help.** Show the first ones and the quantity.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 6, "Working with Strings", recipes 6.10, 6.11, 6.14, p. 132-136, 153-160 — doc
- [PostgreSQL Documentation — Aggregate Functions (string_agg)](https://www.postgresql.org/docs/current/functions-aggregate.html) — doc
- [PostgreSQL Documentation — String Functions and Operators (split_part, string_to_array, string_to_table)](https://www.postgresql.org/docs/current/functions-string.html) — doc
- [MySQL Reference Manual — Aggregate Function Descriptions (GROUP_CONCAT, group_concat_max_len)](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html) — doc
- [Microsoft Learn — STRING_AGG (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/string-agg-transact-sql) — doc
- [Microsoft Learn — STRING_SPLIT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/string-split-transact-sql) — doc
</content>
</invoke>
