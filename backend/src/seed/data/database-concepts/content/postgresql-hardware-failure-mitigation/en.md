---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A disk that dies is easy: the server falls and the replica takes over. The dangerous one is the disk that **returns a wrong value** and continues working. I changed one byte in a table file, and a balance went from 100,500 to 900,500 without any error. This lesson shows how to detect it, and a replica that stays one hour in the past.

## Use Cases

- Discover damaged data before the backup spreads it.
- Verify if checksums are turned on in your database.
- Have a quick exit from a `delete` without a `where`.

## Deep Dive

I tested with PostgreSQL 17, changing one byte of the file with the server turned off.

### Without checksum

| | Without checksum | With checksum |
|---|---|---|
| `select` of the row | **900500**, without warning | error |
| `sum` of the table | wrong, without warning | error |
| `pg_dump` | finishes normally, with the wrong value | fails |

With the checksum turned on, each block of 8 kB has a control number, verified at each read from the disk:

```text
WARNING:  page verification failed, calculated checksum 26572 but expected 17113
ERROR:  invalid page in block 3 of relation base/5/16384
```

An error is good news here: the replica or the backup has the correct value, and you know that you need it.

### Is yours turned on?

```sql
show data_checksums;

select datname, checksum_failures, checksum_last_failure
from pg_stat_database
where checksum_failures > 0;
```

Until PostgreSQL 17, it comes **turned off**. From 18 onwards, `initdb` turns it on, but a database that came from an update with `pg_upgrade` keeps what it had. To turn it on, with the server stopped:

```bash
pg_checksums --enable --progress -D /var/lib/postgresql/data
```

It rewrites all the files. To not stop, do it first on the replica, and then exchange the roles.

### Rows that nobody reads

The check only happens on reading. A damaged block in an old table can stay hidden for months. Read everything once in a while:

- pgBackRest checks all the pages during the backup, if the checksum is on. Look at its log.
- `pg_checksums --check` reads everything, with the server stopped. It is good for a restored copy.
- `pg_amcheck` looks for errors in the **structure**, such as a broken index. In my test it did not notice the exchanged value, because the structure was still valid.

### The replica in the past

A replica copies an error in milliseconds. One more, delayed on purpose, gives time to react:

```mermaid
flowchart LR
    P[(Primary)] -->|immediate| R[(Replica)]
    P -->|receives now, applies later| T[(Replica 1 h behind)]
```

```ini
# replica only for emergencies
recovery_min_apply_delay = '1h'
```

I ran `delete from t` on the primary: 0 rows there, and **100,000** still on the delayed one. The changes had already arrived at it, and were only waiting. So, I could choose the second at which to stop:

```ini
# postgresql.conf of the delayed replica, after stopping it
recovery_target_time = '2026-12-24 14:31:50+00'
recovery_target_action = 'promote'
```

It returned in 1.2 s, with all the rows, including one inserted shortly before the error. In a large database, this is much faster than restoring a backup.

As soon as you notice the error, stop the application of the changes on it, so as not to lose the race: `select pg_wal_replay_pause();`.

### On the machine

Use memory with error correction (ECC), monitor the health of the disk with `smartctl`, and take machine errors in `dmesg` seriously. In the cloud, the provider takes care of this, but the checksum is still worth it.

## Trade-offs

- **The delayed replica does not serve for taking over** in a failure, nor for reports. It is one more machine.
- **It does not replace the backup.** After one hour, the error is in it too.
- **The checksum has a small cost** in writing and reading. PostgreSQL itself changed the default to turned on.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Mitigating the impact of hardware failure", p. 126-131 — doc
- [PostgreSQL Documentation — pg_receivewal](https://www.postgresql.org/docs/current/app-pgreceivewal.html) — doc
- [PostgreSQL Documentation — Replication Settings (recovery_min_apply_delay)](https://www.postgresql.org/docs/current/runtime-config-replication.html) — doc
- [PostgreSQL Documentation — Reliability and the Write-Ahead Log: Data Checksums](https://www.postgresql.org/docs/current/checksums.html) — doc
- [PostgreSQL 18 Release Notes — initdb defaults to enabling data checksums](https://www.postgresql.org/docs/release/18.0/) — doc
