---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A replica is a copy of the server that receives each change right away. It serves for reading and for taking over when the primary fails. This lesson creates one, shows what the confirmation of the commit really guarantees, and the slot that can fill the disk of the primary.

## Use Cases

- Have a server ready to take over.
- Take the reports off the primary.
- Decide between synchronous and asynchronous replication.

## Deep Dive

I ran everything with PostgreSQL 17, with two servers.

```mermaid
sequenceDiagram
    participant A as Application
    participant P as Primary
    participant R as Replica

    A->>P: commit
    P-->>A: ok
    P->>R: sends the WAL
    R->>R: applies the changes
```

### Create

On the primary, create a user with permission for replication, and allow the address in `pg_hba.conf`. On the replica, one command:

```bash
pg_basebackup -h primary -U replicator -D /var/lib/postgresql/data \
  -R -X stream -C -S replica1 --checkpoint=fast
```

`-R` writes the connection settings and creates the file `standby.signal`, which makes the server start as a replica. `-C -S` creates the slot.

Do not forget `--checkpoint=fast`. Without it, my copy of a tiny database waited **more than 4 minutes** before beginning, because it waits for a calm checkpoint.

### See the delay

```sql
select application_name, state, sync_state,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)) as behind,
       replay_lag
from pg_stat_replication;
```

On the same network, with 16 connections writing, the delay was from 0.06 to 3.6 ms. Even so, whoever saves and reads right afterwards on the replica may not find the data. Read from the primary what the user has just changed.

### What does the commit guarantee?

By default, the primary answers before the replica receives it. If it burns at that instant, the last commits are lost. With `synchronous_standby_names`, it waits:

| | Commits per second | If the replica stops |
|---|---|---|
| Asynchronous | 13,804 | the primary continues |
| Synchronous | 9,076 | the commits **stop**, waiting |

With the only synchronous replica stopped, my `insert` stayed stuck. For this reason, use at least two replicas, and `any 1 (r1, r2)`: one answer is enough.

### The slot can fill the disk

The slot makes the primary keep everything that the replica has not yet received. With the replica off, 4.5 million new rows accumulated **608 MB**, and this does not stop. When the disk fills, the primary falls too. Put a limit:

```ini
max_slot_wal_keep_size = 50GB
```

With the limit exceeded, the slot became `lost`, the disk went back to 97 MB, and the replica answered `requested WAL segment ... has already been removed`. It needs to be created again. It is better to lose a replica than the primary. Create an alert on `pg_replication_slots`, and delete the slots of replicas that no longer exist.

### A long query on the replica can be cancelled

While a report ran, a `vacuum` on the primary removed rows that it could still see:

```text
ERROR:  canceling statement due to conflict with recovery
```

Two ways out: increase `max_standby_streaming_delay` on a replica only for reports, which will be further behind; or turn on `hot_standby_feedback`, which makes the primary keep the old rows, and grow more.

## Trade-offs

- **A replica is not a backup.** A `delete` without a `where` arrives there in milliseconds (see `postgresql-backup-barman-and-pgbackrest`).
- **It copies the entire server,** in the same major version. For some tables, or between versions, use logical replication.
- **Promoting is manual** without an extra tool (see `postgresql-ha-automation-with-patroni`).

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 7, "PostgreSQL Replication", recipes "Deciding what to copy", "Securing the WAL stream", "Setting up a hot standby", "Upgrading to asynchronous replication", "Bulletproofing with synchronous replication", "Faking replication with pg_receivewal", p. 282-307](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [PostgreSQL Documentation — Log-Shipping Standby Servers](https://www.postgresql.org/docs/current/warm-standby.html) — doc
- [PostgreSQL Documentation — Hot Standby](https://www.postgresql.org/docs/current/hot-standby.html) — doc
- [PostgreSQL Documentation — Replication (runtime configuration)](https://www.postgresql.org/docs/current/runtime-config-replication.html) — doc
- [PostgreSQL Documentation — Write Ahead Log (runtime configuration)](https://www.postgresql.org/docs/current/runtime-config-wal.html) — doc
- [PostgreSQL Documentation — pg_basebackup](https://www.postgresql.org/docs/current/app-pgbasebackup.html) — doc
- [PostgreSQL Documentation — pg_receivewal](https://www.postgresql.org/docs/current/app-pgreceivewal.html) — doc
- [PostgreSQL Documentation — The Cumulative Statistics System (pg_stat_replication, pg_stat_wal_receiver)](https://www.postgresql.org/docs/current/monitoring-stats.html) — doc
