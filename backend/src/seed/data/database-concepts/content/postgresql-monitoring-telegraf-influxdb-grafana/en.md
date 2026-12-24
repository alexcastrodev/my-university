---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A panel with 80 charts does not warn anyone at 3 in the morning. Six numbers from PostgreSQL anticipate most of the serious problems. This lesson has the queries, the limit of each alert, and how to connect them to Grafana.

## Use Cases

- Create the first alerts of a database.
- Send your own query to Grafana.
- Discover a problem before it stops the application.

## Deep Dive

I ran the queries with PostgreSQL 17.

### The six numbers

```sql
-- 1. open connections, and the limit
select count(*) as open,
       count(*) filter (where state = 'idle in transaction') as forgotten,
       current_setting('max_connections')::int as maximum
from pg_stat_activity where backend_type = 'client backend';

-- 2. the oldest open transaction, in seconds
select coalesce(max(extract(epoch from now() - xact_start)), 0)::int
from pg_stat_activity where backend_type = 'client backend';

-- 3. how far behind each replica is, in bytes
select application_name, pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) as bytes
from pg_stat_replication;

-- 4. how much each slot is holding on the disk
select slot_name, active, pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) as bytes
from pg_replication_slots;

-- 5. age of the oldest transaction id (the database stops near 2 billion)
select datname, age(datfrozenxid) from pg_database order by 2 desc limit 1;

-- 6. is the backup being sent?
select failed_count, last_archived_time, last_failed_time from pg_stat_archiver;
```

| What | Warn when | What happens if you ignore it |
|---|---|---|
| Connections | more than 80% of the limit | `too many clients already` |
| Oldest transaction | more than 10 minutes | tables grow without stopping |
| Delay of the replica | more than 100 MB for 5 minutes | old reading, and loss in a failure |
| Slot | more than 10 GB, or inactive | full disk |
| Age of the ids | more than 500 million | the database refuses writes |
| Backup | last failure after the last success | you discover it when you need it |

Add one from the system: **free disk**, with a warning at 20%. It is one of the most common causes of a database that stops.

### Measure the delay in bytes, not in time

Many guides use `now() - pg_last_xact_replay_timestamp()` on the replica. In my test, with the replica up to date and nobody writing, it gave **8 seconds**, and kept increasing. It measures "how long ago was the last write", not the delay.

### A user only for this

```sql
create role monitor login password '...';
grant pg_monitor to monitor;
alter role monitor set statement_timeout = '5s';
```

`pg_monitor` sees the statistics, and not the data of the tables. The time limit prevents the monitoring itself from becoming a problem.

### Connect to Grafana

```mermaid
flowchart LR
    PG[(PostgreSQL)] --> C[collector] --> T[(time series)] --> G[Grafana] --> A[alert]
```

| Collector | Stores in | When |
|---|---|---|
| Telegraf | InfluxDB | you already use InfluxDB |
| `postgres_exporter` | Prometheus | very common today, mainly on Kubernetes |
| OpenTelemetry Collector | several | you already send traces with it |

The three work. Choose the one that your company already has. In Telegraf, your own query is like this:

```toml
[[inputs.postgresql_extensible]]
  address = "host=10.0.0.10 user=monitor dbname=postgres"

  [[inputs.postgresql_extensible.query]]
    sqlquery = """
      select slot_name, active::int as active,
             pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) as bytes
      from pg_replication_slots
    """
    tagvalue = "slot_name"
```

### A good alert

- **It asks for an action.** If nobody will do anything, it is a chart, not an alert.
- **It waits.** "Above 80% for 5 minutes" avoids waking someone for a peak.
- **It has a link** to the page that says what to do.
- **It looks from the outside too:** a program that does a `select 1` every minute discovers what the database cannot tell when it is off.

## Trade-offs

- **Do not run heavy queries every 10 seconds.** The size of all the tables can be measured once an hour.
- **Keep the monitoring on another server.** If it falls together with the database, it does not warn anyone.
- **For "which query is slow?", numbers are not enough:** use `pg_stat_statements` (see `postgresql-troubleshooting-activity-statements-and-locks`).

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 6, "Monitoring", recipes "Installing and configuring Telegraf", "Adding a custom PostgreSQL monitor to Telegraf", "Installing and configuring InfluxDB", "Installing and configuring Grafana", "Building a graph in Grafana", p. 249-268](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [Telegraf postgresql_extensible input plugin](https://github.com/influxdata/telegraf/tree/master/plugins/inputs/postgresql_extensible) — doc
- [InfluxDB Documentation](https://docs.influxdata.com/) — doc
- [Grafana Documentation](https://grafana.com/docs/) — doc
- [prometheus-community/postgres_exporter](https://github.com/prometheus-community/postgres_exporter) — doc
