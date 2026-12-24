---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

From 17.5 to 17.12 is a **minor** update: it brings security and data corrections, and does not change the format of the files. Many people postpone it for fear of stopping the database. This lesson shows that the stop is of about one second, and how to reduce it even more with a replica.

## Use Cases

- Apply a security correction.
- Create an update routine every three months.
- Differentiate a minor update from a major one.

## Deep Dive

### Minor or major?

| | Minor (17.5 to 17.12) | Major (17 to 18) |
|---|---|---|
| Files | the same | need conversion (`pg_upgrade`) |
| New features | no | yes |
| Return | install the previous one | restore the backup |
| Frequency | every 3 months | every year, supported for 5 |

### Without a replica

I exchanged the version of a container, with the data in a volume:

```bash
docker stop db
docker run -d --name db -v pgdata:/var/lib/postgresql/data postgres:17.12
```

From stopping to accepting connections, **0.8 seconds** passed, and the data was there. My database was small and without use. In a busy one, stopping takes as long as the last checkpoint. Run one before, to shorten it:

```sql
checkpoint;
```

On a machine, install the package and restart. On Debian and Ubuntu, installing the package already restarts the service: do not leave this for the automatic updates.

### With a replica

```mermaid
flowchart LR
    A[update the replica] --> B[exchange the roles] --> C[update the old primary] --> D[exchange back, if you want]
```

1. Update and restart the **replica**. Nobody notices.
2. Wait for it to catch up, in `pg_stat_replication`.
3. Stop the primary and promote the replica: 239 ms in my test (see `postgresql-server-migration-via-streaming-replication`).
4. Update the old one, and connect it as a replica of the new one, with `pg_rewind`.

The replica goes first on purpose. In a minor update, the notes recommend this order when there is a change in replication.

With Patroni, there are two commands:

```bash
patronictl restart cluster replica1
patronictl switchover cluster
```

### Read the notes

Some minor versions ask for something **after** the update, such as rebuilding a type of index that was created with an error. The notes say "A dump/restore is not required", and then "However, if you...". Read this part of **all** the versions that you skipped.

Also update the extensions, which have their own version:

```sql
select name, default_version, installed_version
from pg_available_extensions
where installed_version is distinct from default_version
  and installed_version is not null;
-- then: alter extension name update;
```

### The application

The connections fall in the exchange. A pool that tests the connection and an application that tries again transform one second of stop into one second of slowness. Test this before, with traffic.

## Trade-offs

- **Without a requirement for no stop, one second in the early morning is enough.** The exchange of servers has more steps, and more places for error.
- **Pin the complete version** (`postgres:17.12`). With `postgres:17`, a restart can update without you noticing.
- **Postponing is what is risky.** The corrections of a version tell everyone which failures the previous one has.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Managing software upgrades", p. 122-126 — doc
- [PostgreSQL Documentation — pg_rewind](https://www.postgresql.org/docs/current/app-pgrewind.html) — doc
- [PostgreSQL Documentation — pg_basebackup](https://www.postgresql.org/docs/current/app-pgbasebackup.html) — doc
- [PostgreSQL 18 Release Notes — initdb defaults to enabling data checksums](https://www.postgresql.org/docs/release/18.0/) — doc
