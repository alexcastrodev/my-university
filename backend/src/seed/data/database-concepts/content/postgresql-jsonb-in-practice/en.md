---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Use `jsonb` for the part of the data that really varies, and common columns for the rest. Know how to query and index it, and know its two hidden costs: the planner knows little about what is inside, and changing one field rewrites the whole document.

## Use Cases

- Storing the attributes of products of very different categories.
- Keeping the original body of a webhook, to process again later.
- Deciding whether a new field becomes a column or goes into the JSON.

## Deep Dive

Measured in PostgreSQL 18, with 2 million orders and a column `payload` such as `{"channel": "web", "items": 3, "coupon": "C50"}`.

### Reading

```sql
payload -> 'items'        -- returns jsonb: 3
payload ->> 'items'       -- returns text: '3'
payload @> '{"channel": "web"}'   -- contains?
payload ? 'coupon'        -- has this key?
```

The type matters in `@>`. The number 3 and the text "3" are different:

```sql
SELECT count(*) FROM orders WHERE payload @> '{"items": 3}';     -- 285,714
SELECT count(*) FROM orders WHERE payload @> '{"items": "3"}';   -- 0, without any error
```

### Two ways to index

```sql
-- 1. one known key: B-tree on an expression
CREATE INDEX ON orders ((payload ->> 'coupon'));
SELECT * FROM orders WHERE payload ->> 'coupon' = 'C50';

-- 2. any key: GIN
CREATE INDEX ON orders USING gin (payload jsonb_path_ops);
SELECT * FROM orders WHERE payload @> '{"coupon": "C50"}';
```

| Way | Time for 2,000 rows | Index size |
|---|---|---|
| no index, `->>` | 57 ms | 0 |
| B-tree on the expression | 1.9 ms | 13 MB |
| GIN `jsonb_path_ops` | 7.4 ms | 6.8 MB |
| GIN default | not measured | 13 MB |

`jsonb_path_ops` is half the size, but serves `@>` and not `?`. **The query must use the same form as the index**: the GIN does not help `->>`, and the B-tree does not help `@>`.

### The planner does not see inside

For a common column, PostgreSQL keeps the frequency of the values. For `payload ->> 'coupon'`, it uses a fixed guess:

| Situation | Estimated rows | Real |
|---|---|---|
| without an index on the expression | 9,999 | 2,000 |
| with an index on the expression | 2,000 | 2,000 |

The index on an expression also creates statistics for it. In a query with several tables, an error like this one changes the plan (see `postgresql-explain-and-the-query-planner`).

### Changing one field rewrites everything

```sql
UPDATE doc SET body = jsonb_set(body, '{k1}', '42') WHERE id = 1;
```

The document had 219 kB. After 100 updates of **one** field, the table went from 296 kB to **22 MB**. PostgreSQL writes a new version of the whole value each time. A counter, a status or a date that changes often should be a column.

### Put a limit on the freedom

```sql
ALTER TABLE orders ADD CONSTRAINT items_is_number
    CHECK (jsonb_typeof(payload -> 'items') = 'number');
```

This refuses `{"items": "3"}`, but **accepts `{}`**: without the key, the result is `NULL`, and `CHECK` only refuses `false`. To require the key, add `payload ? 'items' AND ...`.

### From JSON to a column

When a field starts to appear in many queries, bring it out with a generated column:

| Form | Time to add in 2 million rows | Accepts an index |
|---|---|---|
| `GENERATED ALWAYS AS (payload ->> 'channel') VIRTUAL` | 1 ms | not in PostgreSQL 18 |
| `... STORED` | 6,351 ms, rewriting the table | yes |

`VIRTUAL` is new in PostgreSQL 18, and it is the default there. `STORED` locks the table while it rewrites it.

### Which one to choose

- The field is in every row, takes part in a filter, a `JOIN` or a sum: **column**.
- The field varies by type, comes from outside, or is only shown: **`jsonb`**.
- The list grows without limit, such as the items of an order: **another table**.

Durner et al. observe that the lack of a fixed schema makes analytical queries over JSON slow, and gain speed precisely by extracting the most frequent keys. It is the same idea as the generated column, done by the database.

## Trade-offs

- **`jsonb` does not keep the original text.** It loses spaces, the order of the keys and the duplicates. To check the signature of a webhook, keep the original bytes in `text` or `bytea`.
- **There is no foreign key inside the JSON.** A `customer_id` there can point to nobody.
- **The names of the keys are repeated in each row.** In 2 million rows, this takes up space that a column would not.
- **Large documents go to a separate area (TOAST).** Reading any field brings the whole document back. Avoid `SELECT *` when you only need the other columns.

## Documentation Links

- [PostgreSQL Documentation: JSON Types](https://www.postgresql.org/docs/18/datatype-json.html) - doc
- [PostgreSQL Documentation: JSON Functions and Operators](https://www.postgresql.org/docs/18/functions-json.html) - doc
- [PostgreSQL Documentation: Generated Columns](https://www.postgresql.org/docs/18/ddl-generated-columns.html) - doc
- [Durner et al., "JSON Tiles: Fast Analytics on Semi-Structured Data", SIGMOD 2021](https://doi.org/10.1145/3448016.3452809) - paper
