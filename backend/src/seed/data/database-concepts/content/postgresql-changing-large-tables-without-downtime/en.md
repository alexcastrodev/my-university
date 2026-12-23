---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Change the structure of a table with millions of rows while the application uses it. Two things take a system down here: a change that **rewrites** the table, and a quick change that **waits in line** and blocks everybody behind it.

## Use Cases

- A migration took 1 second in the test and froze production for minutes.
- Adding a mandatory column, a foreign key or a unique index to a large table.
- Changing the type of a column, such as `int` to `bigint` before the ids run out.

## Deep Dive

### What is instant and what is not

Measured in PostgreSQL 18, in a table with 5 million rows:

| Change | Time | Why |
|---|---|---|
| add a column with a constant default | **0.7 ms** | only the catalog changes |
| add a column with `default gen_random_uuid()` | 4,160 ms | one value per row: rewrites the table |
| `int` to `bigint` | 2,380 ms | rewrites the table |
| `varchar(10)` to `varchar(20)` | 0.2 ms | what is there still fits |
| `varchar(20)` to `varchar(5)` | 1,835 ms | rewrites the table |
| `set not null` | 525 ms | reads everything to check |

Almost every `ALTER TABLE` takes an `ACCESS EXCLUSIVE` lock, which blocks even `SELECT`. The time in the table is the time with the table **stopped**. With 500 million rows, multiply it by 100.

### The line of locks

This is the most common accident. A report has been reading the table for some seconds. Someone runs an `ALTER` that takes 0.7 ms. It has to wait for the report. And everything that arrives **after** it waits too:

```
report                                   6 s, only reading
ALTER TABLE orders ADD COLUMN x int      waited 4,965 ms
SELECT id FROM orders WHERE id = 5       waited 3,978 ms
```

The `SELECT` does not conflict with the report. It conflicts with the `ALTER` that is ahead of it in the line. An instant change stopped the table for the whole duration of the report.

### `lock_timeout`: give up quickly

```sql
SET lock_timeout = '500ms';
ALTER TABLE orders ADD COLUMN x int;
-- ERROR:  canceling statement due to lock timeout
```

In the same scenario, the `ALTER` gave up in 501 ms and the `SELECT` waited 398 ms. The migration tool tries again after a few seconds, until it finds a free moment. **Use this in every migration.**

### Constraints in two steps

Checking the existing rows is what takes time. PostgreSQL allows separating the two parts:

```sql
-- 1. applies to new rows; takes 0.7 ms
ALTER TABLE orders ADD CONSTRAINT orders_customer_fk
    FOREIGN KEY (customer_id) REFERENCES customers NOT VALID;

-- 2. checks the old ones; 401 ms, without blocking reads and writes
ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_fk;
```

The total is the same. The difference is that the slow part uses a weaker lock (`SHARE UPDATE EXCLUSIVE`), which lets the application read and write. Run the two steps in **separate transactions**: in the same one, the strong lock of the first lasts until the end of the second.

Since PostgreSQL 18, this also works for `NOT NULL`:

```sql
ALTER TABLE orders ADD CONSTRAINT total_not_null NOT NULL total NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT total_not_null;
```

### Unique, without blocking

```sql
CREATE UNIQUE INDEX CONCURRENTLY orders_code_uq ON orders (code);
ALTER TABLE orders ADD CONSTRAINT orders_code_uq UNIQUE USING INDEX orders_code_uq;
```

See `postgresql-concurrent-index-creation` for the invalid index that remains when it fails.

### When a rewrite is unavoidable

For `int` to `bigint`, make the change in parts, with a new column:

1. Add `id_new bigint`, without a default.
2. The application writes to both (or a trigger does it).
3. Fill in the old rows in **batches** of some thousands, with a `COMMIT` in each one:

```sql
UPDATE orders SET id_new = id
WHERE id > :last AND id <= :last + 5000 AND id_new IS NULL;
```

4. Check that nothing is missing. The application starts reading from the new one.
5. Remove the old one, in another deploy.

One single `UPDATE` of the whole table would keep the locks of all the rows until the end, and would leave a dead copy of each one (see `postgresql-mvcc-vacuum-and-isolation-levels`).

### The order in relation to the deploy

During a deploy, the old and the new versions of the application run together. Therefore the structure needs to serve both:

- **Add**: first the migration, then the code.
- **Remove**: first the code stops using it, then the migration, in a later deploy.
- **Rename**: does not exist. It is an addition, a copy and a removal.

### Before running

```sql
SELECT pid, now() - xact_start AS age, state, left(query, 60)
FROM pg_stat_activity
WHERE xact_start IS NOT NULL ORDER BY xact_start LIMIT 5;
```

An old transaction in this list is the one that will hold your migration.

## Trade-offs

- **More steps and more deploys.** For a table with 10 thousand rows, the direct `ALTER` is right.
- **A constraint that is `NOT VALID` gives no guarantee about the past.** Schedule the validation, or it will be forgotten.
- **`lock_timeout` makes the migration fail.** This is intended, but the pipeline needs to know how to repeat it.
- **A table with two versions of the column is confusing.** The transition should last days, not months.
- **The times are from one machine, with the table in memory.** What is worth comparing is instant against proportional to the size.

## Documentation Links

- [PostgreSQL 18: ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html) - doc
- [PostgreSQL 18: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
