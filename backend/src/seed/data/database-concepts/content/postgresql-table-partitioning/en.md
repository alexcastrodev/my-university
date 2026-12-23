---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Divide a large table into smaller ones that PostgreSQL treats as a single one. The main gain is not speed in every query: it is removing old data in an instant, and keeping maintenance possible. The price is that the partition key enters every primary key and should enter every query.

## Use Cases

- A table of events or logs from which one month must be deleted every month.
- A table so big that `VACUUM` and index creation take hours.
- Queries that almost always filter by period or by customer.

## Deep Dive

Measured in PostgreSQL 18, with 2.9 million rows in 24 months.

### Create by period

```sql
CREATE TABLE measurements (
    id bigint NOT NULL,
    at timestamptz NOT NULL,
    value int
) PARTITION BY RANGE (at);

CREATE TABLE measurements_2026_01 PARTITION OF measurements
    FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');   -- the end is not included

CREATE INDEX ON measurements (at);   -- creates the index in every partition
```

The application reads and writes in `measurements`. There is also `LIST` (by country, by customer) and `HASH` (just to divide evenly).

### Removing a month

| Way | Time | What is left |
|---|---|---|
| `DELETE` + `VACUUM` in the common table | 36 ms + 27 ms | space to reuse, and indexes to clean |
| `DETACH` + `DROP TABLE` of the partition | 1.4 ms + 2.1 ms | nothing |

Here a month has only 120,000 rows. The `DELETE` grows with the number of rows, and the `DROP` hardly changes. In production, prefer `DETACH PARTITION ... CONCURRENTLY`, which does not block the queries of the other partitions.

### Pruning: read only the partition you need

```sql
SELECT count(*) FROM measurements WHERE at >= '2025-06-01' AND at < '2025-07-01';
-- Seq Scan on measurements_2025_06: only one of the 24
```

It also works with parameters, in a prepared query: the plan shows `Subplans Removed: 22`. But two things prevent it:

```sql
SELECT * FROM measurements WHERE id = 5;                              -- without the key: reads all
SELECT * FROM measurements WHERE date_trunc('month', at) = '2025-06-01';  -- function on the key: reads all
```

Compare the key directly, with `>=` and `<`.

### The primary key must include the partition key

```
ALTER TABLE measurements ADD PRIMARY KEY (id);
ERROR:  unique constraint on partitioned table must include all partitioning columns
```

Each partition has its own index, so PostgreSQL cannot guarantee uniqueness over all of them by `id` alone. The key becomes `(id, at)`, and this accepts the same `id` with two different dates. If you need a unique `id` in the whole table, generate it with a sequence or with `uuidv7()`.

### The missing partition

```
ERROR:  no partition of relation "measurements" found for row
DETAIL:  Partition key of the failing row contains (at) = (2030-01-01 00:00:00+00).
```

It is the most common failure: the first day of the month arrives and nobody created the partition. Create them months ahead, with a scheduled job or with the `pg_partman` extension, and monitor how many future ones exist.

A `DEFAULT` partition receives what does not fit, but it creates another problem. When you try to create the right one afterwards:

```
ERROR:  updated partition constraint for default partition "p_default" would be violated by some row
```

You need to move the rows first. Use `DEFAULT` as a safety net with an alert, not as a plan.

### Too many partitions also cost

Planning time of a simple query:

| Partitions | With the key | Without the key |
|---|---|---|
| 10 | 0.015 ms | 0.031 ms |
| 100 | 0.028 ms | 0.230 ms |
| 1,000 | 0.022 ms | 3.974 ms |

With the key, the number hardly matters. Without it, planning alone takes 4 ms with 1,000 partitions. Choose the size so as to have dozens or a few hundred, not one per day during ten years.

### Do you need it?

Agrawal et al. treat partitioning as a decision that must be made together with the indexes, because one changes the value of the other. In practice, a good index usually solves the query. Partition when you need to **discard data by period** or when the maintenance of the table no longer fits in the available time.

## Trade-offs

- **It does not replace an index.** To fetch 14 rows out of 2 million, an index is enough. Partitioning helps when the query reads a large part of a partition.
- **It is difficult to change later.** The key is chosen at creation. Changing it means copying the data to another table.
- **Autovacuum does not analyze the parent table.** It deals with each partition. Run `ANALYZE measurements` from time to time, so that the planner has statistics of the whole.
- **It is not sharding.** Everything stays on the same server (see `postgresql-data-distribution-fdw-and-sharding`).

## Documentation Links

- [PostgreSQL Documentation: Table Partitioning](https://www.postgresql.org/docs/18/ddl-partitioning.html) - doc
- [PostgreSQL Documentation: ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html) - doc
- [pg_partman: partition management extension](https://github.com/pgpartman/pg_partman) - doc
- [Agrawal et al., "Integrating Vertical and Horizontal Partitioning into Automated Physical Database Design", SIGMOD 2004](https://doi.org/10.1145/1007568.1007609) - paper
