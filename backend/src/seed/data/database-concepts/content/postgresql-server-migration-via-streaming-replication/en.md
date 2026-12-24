---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You need to take the database to a new machine. Copying with `pg_dump` stops the application for the whole duration of the copy. With replication, the copy happens with everything in operation, and the downtime is only that of the exchange: in my test, **239 ms**. This lesson has the complete order, and how to return if something goes wrong.

## Use Cases

- Change the machine, disk or cloud provider.
- Increase a disk without a long stop.
- Move the database to another data center.

## Deep Dive

I ran everything with PostgreSQL 17, with 2 million rows.

```mermaid
sequenceDiagram
    participant A as Application
    participant O as Old
    participant N as New

    O->>N: continuous replication
    A->>A: stops writing
    O->>O: stops
    N->>N: pg_promote
    A->>N: connects to the new one
```

### Days before

1. Create the new server with the **same major version**, and the same extensions.
2. Copy with `pg_basebackup`, as in `postgresql-streaming-replication-hot-standby-and-slots`.
3. Compare the settings: memory, `max_connections` and `pg_hba.conf`.
4. Verify the operating system. If the version of the text library (glibc) changed, the order of the letters may have changed, and the indexes of text need a `reindex`. PostgreSQL warns with `collation version mismatch`.
5. Rehearse the exchange on a copy.

### At the time of the exchange

First, stop the application, or put it in read mode. Then verify that nothing is missing:

```sql
-- on the old one, with the application stopped
select pg_current_wal_lsn();

-- on the new one: it must be equal or greater
select pg_last_wal_replay_lsn();
```

When they match:

```bash
pg_ctl -D /data -m fast stop                      # on the old one
psql -h new -c "select pg_promote()"              # on the new one
```

A normal stop (`fast`) sends to the replica everything that is missing before ending. In my test, from stopping the old one to the new one accepting writes, 239 ms passed. In real life, most of the time is in changing the address of the application: use a DNS name with a short TTL, or a proxy, prepared days before.

### Do not let the old one return by itself

After the exchange, I started the old server again. It came up as if nothing had happened, and **accepted a write**. That row was lost. Two servers accepting writes is the worst situation of a migration.

Disable the service, and also block the port:

```bash
systemctl disable --now postgresql
```

### How to return

While you do not delete the old one, there is a way back. `pg_rewind` transforms it into a replica of the new one, copying only what changed:

```bash
pg_rewind -D /data --source-server="host=new user=postgres dbname=postgres" -R
```

It took 0.4 s, and needs `wal_log_hints = on` (or checksums) turned on **before**. After it, the row that had been written on the wrong server disappeared, as expected.

### After

- Run a query on the main screens, and look at the log.
- Verify that the backup and the monitoring point to the new one.
- Delete the old slots.
- Keep the old server turned off for a few days.

## Trade-offs

- **It does not change the major version.** For this, use logical replication or `pg_upgrade`.
- **Between different architectures, such as x86 and ARM, there is no guarantee.** Use logical replication.
- **For a small database that can stop for 10 minutes, `pg_dump` is simpler.**

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Managing system migrations", p. 118-121 — doc
- [PostgreSQL Documentation — pg_basebackup](https://www.postgresql.org/docs/current/app-pgbasebackup.html) — doc
- [PostgreSQL Documentation — The Cumulative Statistics System (pg_stat_replication)](https://www.postgresql.org/docs/current/monitoring-stats.html) — doc
- [PostgreSQL Documentation — Log-Shipping Standby Servers](https://www.postgresql.org/docs/current/warm-standby.html) — doc
