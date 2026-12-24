---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A table with 500,000 rows went from 67 MB to 269 MB without receiving a single new row. In PostgreSQL, updating creates a new copy of the row, and the old one continues to occupy space. This lesson shows how to see this waste, how to clean it, and why the file does not become smaller.

## Use Cases

- Discover why a table grows without receiving data.
- Decide whether the `autovacuum` needs an adjustment.
- Find indexes that nobody uses.

## Deep Dive

I ran everything with PostgreSQL 17. I turned off the `autovacuum` in this table to see the effect.

### The waste

I updated all the rows 3 times:

| | Before | After |
|---|---|---|
| Table | 67 MB | **269 MB** |
| Index | 11 MB | 21 MB |
| `select count(*)` | 16 ms | 80 ms |

### See it

```sql
select relname,
       pg_size_pretty(pg_total_relation_size(relid)) as size,
       n_live_tup, n_dead_tup,
       last_autovacuum
from pg_stat_user_tables
order by n_dead_tup desc
limit 10;
```

It showed 500,000 live and 1,500,000 dead. It is an estimate, and it is cheap. For an exact measurement, use `pgstattuple`, which reads the whole table:

```sql
create extension pgstattuple;
select tuple_percent, dead_tuple_percent, free_percent from pgstattuple('orders');
-- 23.54 | 0 | 72.75
```

Look at `free_percent` too: the dead rows had already been removed inside the pages, and what was left was **73% of empty space**.

### Clean it

| Command | Size after | Blocks the table? |
|---|---|---|
| `vacuum` | 270 MB, with the space free for reuse | no |
| `vacuum full` | **67 MB** | **yes**, even reading |

After the common `vacuum`, I updated everything again and the table remained at 270 MB: the space was reused. This is the normal state. `vacuum full` is only for a table that will not grow again. The `pg_repack` extension does the same, blocking for very little time.

### When the `vacuum` does not clean

I left a transaction open in another connection, and ran the `vacuum`:

```text
tuples: 0 removed, 1000000 remain, 500000 are dead but not yet removable
```

It could not remove anything, because that transaction could still need the old rows. A forgotten transaction, or an abandoned replication slot, makes **all** the tables grow. See the oldest one:

```sql
select pid, state, age(now(), xact_start) as open_for, left(query, 60)
from pg_stat_activity
where xact_start is not null
order by xact_start
limit 5;
```

### Adjust for a large table

By default, the `autovacuum` acts when 20% of the table is dead. In 100 million rows, there are 20 million. Reduce it only in this table:

```sql
alter table events set (autovacuum_vacuum_scale_factor = 0.02);
```

### Indexes that nobody uses

```sql
select indexrelname, idx_scan, last_idx_scan,
       pg_size_pretty(pg_relation_size(indexrelid)) as size
from pg_stat_user_indexes
order by idx_scan, pg_relation_size(indexrelid) desc;
```

Each index makes every write slower. Before deleting one with zero uses, verify also the replicas, which have their own count, and whether it guarantees a `unique` rule.

An update that does not change an indexed column, with free space in the page, does not touch the indexes. With `fillfactor = 70`, 8,691 of 10,000 updates used this path. After I created an index on the changed column: **zero**.

## Trade-offs

- **Some waste is normal and healthy.** Worry when it goes above half of the table.
- **To delete old data by date, use partitions:** removing one leaves no waste.
- **Never turn off the `autovacuum`.** If it bothers, it is usually because it runs too little.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Identifying important tables", p. 100-105 — doc
- [PostgreSQL Documentation — The Cumulative Statistics System (pg_stat_user_tables, pg_stat_reset)](https://www.postgresql.org/docs/current/monitoring-stats.html) — doc
- [PostgreSQL Documentation — pgstattuple](https://www.postgresql.org/docs/current/pgstattuple.html) — doc
- [PostgreSQL 16 Release Notes — last_seq_scan/last_idx_scan added to pg_stat_*_tables](https://www.postgresql.org/docs/16/release-16.html) — doc
