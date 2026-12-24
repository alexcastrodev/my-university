---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"The database is slow." Three questions solve most cases: what is running **now**, who is waiting for whom, and which query consumes the most time **over the day**. This lesson has one ready query for each, and an order for investigating.

## Use Cases

- Investigate a slowness that is happening now.
- Discover which query to optimize first.
- Give access for someone to see the activity without being an administrator.

## Deep Dive

I ran everything with PostgreSQL 17.

### 1. What is running now?

```sql
select pid, state, wait_event_type, wait_event,
       age(now(), query_start) as running_for,
       left(query, 80) as query
from pg_stat_activity
where state <> 'idle' and pid <> pg_backend_pid()
order by query_start;
```

`wait_event_type` says what it is waiting for:

| Value | Meaning |
|---|---|
| empty | using the processor |
| `IO` | reading or writing on the disk |
| `Lock` | waiting for another transaction |
| `Client` | waiting for the application |

`Client` with `idle in transaction` is the application that opened a transaction and stopped.

### 2. Who is waiting for whom?

```sql
select w.pid as waiting, left(w.query, 50) as waiting_query,
       b.pid as blocking, b.state as blocking_state, left(b.query, 50) as last_query
from pg_stat_activity w
cross join lateral unnest(pg_blocking_pids(w.pid)) as x(pid)
join pg_stat_activity b on b.pid = x.pid;
```

If the list is empty, there is nobody blocked, and the problem is another. To remove whoever is blocking, see `postgresql-terminating-rogue-connections`.

To have the history, turn on `log_lock_waits`. The log then says:

```text
process 291 still waiting for ShareLock on transaction 753 after 1005.783 ms
```

### 3. Which query consumes the most?

```sql
select calls,
       round(total_exec_time::numeric)    as total_ms,
       round(mean_exec_time::numeric, 2)  as average_ms,
       left(query, 80)                    as query
from pg_stat_statements
order by total_exec_time desc
limit 10;
```

In 4 seconds of load:

| calls | total_ms | average_ms | query |
|---|---|---|---|
| 35346 | **4083** | 0.12 | `UPDATE pgbench_branches ...` |
| 35346 | 1131 | 0.03 | `UPDATE pgbench_tellers ...` |
| 35346 | 785 | 0.02 | `UPDATE pgbench_accounts ...` |

Order by the **total**, not by the average. The first query takes 0.12 ms, and never appears in a log of slow queries. Even so, it is where most of the time went.

To turn it on, put `pg_stat_statements` in `shared_preload_libraries`, restart, and run `create extension pg_stat_statements`. To measure a period, run `select pg_stat_statements_reset()` at the beginning.

### 4. And only then, the plan

With the query in hand, `explain (analyze, buffers)` shows why it is slow. Look for the difference between the estimated and the real `rows`, and for a `Seq Scan` with many rows discarded.

### Access without being an administrator

```sql
grant pg_monitor to support;
```

A common user sees the other sessions, but not the text of their queries. The `pg_monitor` role gives this vision, without giving access to the tables.

## Trade-offs

- **The text of the queries can have personal data,** if the application joins values into the SQL. Use parameters.
- **The statistics are lost with a reset.** For the history, save them every hour, or use a monitoring tool.
- **If the database is calm and the application is slow,** look for the time between them: the network, the pool, or many small queries (N+1).

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 5, "Troubleshooting", recipes "Checking the pg_stat_activity view", "Checking the pg_stat_statements view", "Deciphering database locks", p. 203-215](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [PostgreSQL Documentation — The Statistics Collector (pg_stat_activity)](https://www.postgresql.org/docs/current/monitoring-stats.html) — doc
- [PostgreSQL Documentation — pg_stat_statements](https://www.postgresql.org/docs/current/pgstatstatements.html) — doc
- [PostgreSQL Documentation — Predefined Roles (pg_monitor, pg_read_all_stats)](https://www.postgresql.org/docs/current/predefined-roles.html) — doc
- [PostgreSQL Documentation — pg_locks](https://www.postgresql.org/docs/current/view-pg-locks.html) — doc
