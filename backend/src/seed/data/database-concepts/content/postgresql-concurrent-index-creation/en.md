---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`create index` blocks all the writes in the table until it finishes. In a large table, this stops the application. `concurrently` avoids this, but it can fail and leave behind an index that nobody uses. This lesson shows how to create an index in production, and how to verify that it worked.

## Use Cases

- Create an index in a table in use.
- Discover why an index exists and is not used.
- Write a safe migration.

## Deep Dive

I ran everything with PostgreSQL 17, in a table with 2 million rows, with another connection inserting without stopping.

### The difference

| Command | Creation time | Slowest insert |
|---|---|---|
| `create index` | 677 ms | **681 ms**, the whole creation |
| `create index concurrently` | 882 ms | 92 ms |

In a table 100 times larger, the first one would stop the writes for more than one minute.

```sql
create index concurrently orders_customer_idx on orders (customer_id);
```

It reads the table twice, so it takes longer in total. In exchange, the application continues.

```mermaid
sequenceDiagram
    participant W as Writes
    participant PG as CREATE INDEX CONCURRENTLY

    PG->>PG: register the index as INVALID
    par writes continue
        W->>PG: insert, update, delete
    and
        PG->>PG: reading 1, builds the index
    end
    par writes continue
        W->>PG: insert, update, delete
    and
        PG->>PG: reading 2, gets what arrived during reading 1
    end
    PG->>PG: waits for the old transactions, marks as VALID
```

### It can fail and leave the remains

I tried to create a unique index in a table with repeated values. It gave an error, and the index stayed there, **invalid**:

```sql
select indexrelid::regclass as index
from pg_index
where not indisvalid;
```

An invalid index does not help any query, and can still be updated in the writes. And the trap: running it again with `if not exists` answered `already exists, skipping`. The migration passes, and the index never works.

The correct way is to delete and create again:

```sql
drop index concurrently if exists orders_customer_idx;
create index concurrently orders_customer_idx on orders (customer_id);
```

### Not within a transaction

`CREATE INDEX CONCURRENTLY cannot run inside a transaction block`. The migration tools open a transaction by default. In Flyway, put `executeInTransaction=false` in a file `.conf` with the name of the script. In Rails, use `disable_ddl_transaction!`. In EF Core, `migrationBuilder.Sql(..., suppressTransaction: true)`.

### It waits for the old transactions

With a transaction open for 6 seconds in another connection, the creation took **4.5 seconds** in the place of less than 1. A forgotten transaction makes it wait forever. If it seems stopped, look at `pg_stat_activity`. The progress is in `pg_stat_progress_create_index`.

### Beware also of `alter table`

A `select` was in an open transaction. An `alter table ... add column` arrived, which is instantaneous but needs an exclusive lock, and began to wait. The next `select`, a simple one, stayed behind it in the queue: **3.5 seconds** stopped. Always put a limit before a change of structure:

```sql
set lock_timeout = '2s';
alter table orders add column note text;   -- if it fails, try again later
```

## Trade-offs

- **In a new or empty table, use the common `create index`.** It is faster and does not leave remains.
- **To exchange an index that has grown too much, use `reindex index concurrently`.**
- **In a partitioned table, `concurrently` does not work directly.** Create it on each partition, and join them with `alter index ... attach partition`.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Reducing contention with concurrent indexes", p. 114-117 — doc
- [PostgreSQL Documentation — CREATE INDEX (Building Indexes Concurrently)](https://www.postgresql.org/docs/current/sql-createindex.html) — doc
- [PostgreSQL Documentation — REINDEX (Rebuilding Indexes Concurrently)](https://www.postgresql.org/docs/current/sql-reindex.html) — doc
