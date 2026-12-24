---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

After a restart, the memory of PostgreSQL is empty, and the first queries read from the disk. In a large database, this can mean minutes of slowness exactly when everyone returns. This lesson shows how to make PostgreSQL itself remember what was in memory and load it again.

## Use Cases

- Restart a large database without a slow period.
- Prepare a replica before sending traffic to it.
- Load a table in memory before a heavy report.

## Deep Dive

I ran everything with PostgreSQL 17.

### The automatic form

One line in the configuration, and a restart:

```ini
shared_preload_libraries = 'pg_prewarm'
```

A process saves the list of the blocks that are in memory, every 5 minutes and when shutting down, in the file `autoprewarm.blocks`. When starting, it reads the list and loads them. The log after my restart:

```text
autoprewarm successfully prewarmed 24233 of 24233 previously-loaded blocks
```

The file had 57 kB: it saves only the addresses, not the data.

```mermaid
sequenceDiagram
    participant PG as PostgreSQL
    participant F as autoprewarm.blocks
    participant D as Disk

    PG->>F: saves the list of blocks in memory
    Note over PG: restarts, the memory is empty
    PG->>F: reads the list
    PG->>D: asks for each block
    D-->>PG: the memory is full again
```

### The manual form

```sql
create extension pg_prewarm;
select pg_prewarm('orders');              -- the table
select pg_prewarm('orders_pkey');         -- an index is loaded separately
```

It loaded 22,784 blocks (178 MB) in **82 ms**, because the operating system still had the file in its memory. From a cold disk, it takes the time of reading the file.

### What is in memory now?

```sql
create extension pg_buffercache;

select c.relname, pg_size_pretty(count(*) * 8192) as in_memory
from pg_buffercache b
join pg_class c on b.relfilenode = pg_relation_filenode(c.oid)
where b.reldatabase = (select oid from pg_database where datname = current_database())
group by c.relname
order by count(*) desc
limit 10;
```

### Is it worth it?

There are two layers of memory: that of PostgreSQL and that of the operating system.

| What restarted | Memory of PostgreSQL | Memory of the system |
|---|---|---|
| only PostgreSQL | empty | **still full** |
| the entire machine, or a new one | empty | empty |

I restarted only PostgreSQL. A query took 24 ms the first time and 17 ms the second. The difference was small, because the system still had the data. The gain tends to be large when the machine is a new one: a change of server, a replica that has just been created, a container in another host.

### Look at the plan

`explain (analyze, buffers)` shows where the data came from: `shared hit` came from the memory of PostgreSQL, and `read` came from outside. After heating, the same query went from `read=5696` to `hit=6640`.

## Trade-offs

- **Loading more than fits only expels what was there.** Do not load a table larger than `shared_buffers`.
- **During the loading, the disk is busy.** In a very large database, the first queries compete with it.
- **A replica heats what the replica reads.** If it becomes the primary, the traffic is different.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Defusing cache poisoning", p. 106-110 — doc
- [PostgreSQL Documentation — pg_prewarm (including the autoprewarm background worker)](https://www.postgresql.org/docs/current/pgprewarm.html) — doc
- [PostgreSQL Documentation — The Cumulative Statistics System (pg_stat_user_tables, pg_stat_user_indexes)](https://www.postgresql.org/docs/current/monitoring-stats.html) — doc
- [pgFincore — GitHub repository and documentation](https://github.com/klando/pgfincore) — doc
