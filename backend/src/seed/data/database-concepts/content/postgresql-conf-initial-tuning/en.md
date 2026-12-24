---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

PostgreSQL comes configured to start on any machine, even a very small one. On a real server, about ten settings deserve a change. This lesson shows which ones, a starting value for each, and why "more memory" is not always faster.

## Use Cases

- Configure a new server.
- Review a server that has always used the default values.
- Choose limits that protect the database from the application.

## Deep Dive

I ran everything with PostgreSQL 17.

### A starting point

```ini
# a server only for the database, with 16 GB of memory and an SSD
shared_buffers = 4GB                # 25% of the memory
effective_cache_size = 12GB         # 75%: it only informs, it does not reserve
work_mem = 16MB                     # per operation, not per connection
maintenance_work_mem = 1GB          # vacuum and create index
random_page_cost = 1.1              # the default 4 is for a spinning disk
max_wal_size = 4GB                  # fewer checkpoints

# protection
idle_in_transaction_session_timeout = 60s
lock_timeout = 10s

# to be able to investigate later
log_min_duration_statement = 500ms
log_lock_waits = on
shared_preload_libraries = 'pg_stat_statements'
```

The defaults show why the change is necessary: `shared_buffers` is 128 MB, `work_mem` is 4 MB, and the four settings of protection and log are **turned off**.

### `work_mem` is multiplied

The value is for each sort or hash operation. A query can have several, and each parallel process has its own. With 100 connections, 2 operations and 16 MB, there can be 3.2 GB **besides** `shared_buffers`. A very large value makes the server run out of memory exactly at the time of greatest use.

And more memory is not always faster. Sorting 2 million rows:

| `work_mem` | Method | Time |
|---|---|---|
| 4 MB | on disk, 135 MB | **598 ms** |
| 400 MB | in memory, 205 MB | 700 ms |

In this test, with a fast disk, sorting in memory lost. Measure with your queries. If only one report needs more, change it only there:

```sql
begin;
set local work_mem = '256MB';
select ...;
commit;
```

### Few connections

`max_connections = 100` is enough for most. Each connection is a process of the operating system. If the application needs more, put a pool in front (see `postgresql-connection-pooling-haproxy-pgbouncer`).

### What not to change

- **`fsync = off`:** faster, and it can corrupt the database in a power outage. Never in production.
- **`autovacuum = off`:** the tables grow without stopping (see `postgresql-table-activity-and-bloat-stats`).

### Change one thing at a time

Save the numbers of before, change, wait for a day of normal use and compare. A bad query or a missing index costs much more than any of these settings.

## Trade-offs

- **In a container, use the limit of the container** in the calculations, not the memory of the machine.
- **Some settings ask for a restart,** such as `shared_buffers` (see `postgresql-pg-settings-context-and-scope`).
- **In a managed service, part of this comes ready.** Still check the four settings of protection and log.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Configuration – getting it right the first time", p. 91-96 — doc
- [PostgreSQL Documentation — Server Configuration](https://www.postgresql.org/docs/current/runtime-config.html) — doc
- [PostgreSQL Documentation — Write Ahead Log Configuration](https://www.postgresql.org/docs/current/runtime-config-wal.html) — doc
- [PostgreSQL Documentation — pg_settings](https://www.postgresql.org/docs/current/view-pg-settings.html) — doc
- [PGTune — configuration estimator](https://pgtune.leopard.in.ua/) — doc
- [PostgreSQL Documentation — Replication settings (wal_keep_size, max_replication_slots, max_wal_senders)](https://www.postgresql.org/docs/current/runtime-config-replication.html) — doc
- [EnterpriseDB — Why you should use connection pooling with max_connections](https://www.enterprisedb.com/postgres-tutorials/why-you-should-use-connection-pooling-when-setting-maxconnections-postgres) — doc
