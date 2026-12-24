---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Common replication copies the entire server. Logical replication sends **rows** of the tables that you choose, even to another version of PostgreSQL. It has four traps that only appear in production, and this lesson provokes all of them.

## Use Cases

- Change the major version with little downtime.
- Send some tables to another system.
- Join tables of several databases in one.

## Deep Dive

I ran everything with PostgreSQL 17, with two servers.

```mermaid
flowchart LR
    A[(Source)] -->|publication| S[slot]
    S -->|changed rows| B[(Target)]
    B -->|subscription| B
```

### Create

The structure is **not** copied. Take it first:

```bash
pg_dump --schema-only -t orders -t customers "$SOURCE" | psql "$TARGET"
```

```sql
-- on the source (wal_level = logical)
create publication sales for table orders, customers;

-- on the target
create subscription sales
  connection 'host=source dbname=app user=replicator'
  publication sales;
```

The existing rows are copied, and then the changes begin to arrive.

### Trap 1: a new column stops everything

I added a column to the source, and inserted a row. The target stopped, with this in the log:

```text
ERROR:  logical replication target relation "public.orders" is missing replicated column: "note"
```

The application on the source notices nothing. After I created the column on the target, it continued by itself. The order: add **first on the target**, and remove **first on the source**.

### Trap 2: a table without a primary key

An `insert` passed. The `update` gave an error, and in the **source**, that is, in your application:

```text
ERROR:  cannot update table "logs" because it does not have a replica identity and publishes updates
```

Create a primary key before publishing the table.

### Trap 3: the sequences do not go

The rows arrived with their `id`, but the sequence of the target continued at 1. The first `insert` there gave `duplicate key value`. When changing servers, adjust them:

```sql
select setval(pg_get_serial_sequence('orders', 'id'), (select max(id) from orders));
```

### Trap 4: a conflict stops the queue

The target accepts writes. I inserted the row 3000 there, and then the same one on the source. The replication began to repeat the error, and the row 3001, which had no problem, **did not arrive either**. When I deleted the row from the target, both arrived.

Give the application only read permission on the replicated tables of the target.

### Watch over

```sql
-- on the target: did it stop with an error?
select subname, apply_error_count, sync_error_count from pg_stat_subscription_stats;

-- on the source: how much is waiting?
select slot_name, active,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)) as waiting
from pg_replication_slots
where slot_type = 'logical';
```

While the target is stopped, the slot keeps everything on the source, and can fill its disk.

## Trade-offs

- **For a server ready to take over, use common replication.** It copies everything, including the structure.
- **Large transactions arrive only after the commit,** by default, and can delay the queue.
- **PostgreSQL 18 records conflicts in more detail,** but still does not solve them by itself.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 7, "PostgreSQL Replication", recipe "Copying a few tables with native logical replication", p. 332-336](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [PostgreSQL Documentation — Logical Replication](https://www.postgresql.org/docs/current/logical-replication.html) — doc
- [PostgreSQL Documentation — Logical Replication Restrictions](https://www.postgresql.org/docs/current/logical-replication-restrictions.html) — doc
- [PostgreSQL Documentation — Conflicts in Logical Replication](https://www.postgresql.org/docs/current/logical-replication-conflicts.html) — doc
- [PostgreSQL Documentation — CREATE PUBLICATION](https://www.postgresql.org/docs/current/sql-createpublication.html) — doc
- [PostgreSQL Documentation — CREATE SUBSCRIPTION](https://www.postgresql.org/docs/current/sql-createsubscription.html) — doc
- [PostgreSQL Documentation — pg_createsubscriber](https://www.postgresql.org/docs/current/app-pgcreatesubscriber.html) — doc
