---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Someone ran `delete from orders`, without a `where`, at 14:32. A replica does not help: it also deleted everything. A copy from last night loses the entire day. This lesson assembles a backup that returns to **any second**, and executes this recovery for real.

## Use Cases

- Recover the database to the instant before an error.
- Choose between `pg_dump`, pgBackRest and Barman.
- Verify that the backup really works.

## Deep Dive

I ran everything with PostgreSQL 17 and pgBackRest 2.60.

### Two types of backup

| | `pg_dump` | pgBackRest or Barman |
|---|---|---|
| Copies | the data, as commands | the files, and each change (WAL) |
| Goes back to | the time of the copy | **any second** |
| Restores | one table, in any version | the entire server, same major version |
| 2 million rows | 2.3 s to save, 1.1 s to restore | 2 s to save, **0.6 s** to restore |

Use the second as the main one. `pg_dump` is good for taking one table, or for a small database. Remember that it does not save the users: use `pg_dumpall --globals-only`.

### Configure

```ini
# /etc/pgbackrest/pgbackrest.conf
[global]
# in production: S3 or another server
repo1-path=/var/lib/pgbackrest
repo1-retention-full=2
start-fast=y
compress-type=zst

[main]
pg1-path=/var/lib/postgresql/data
```

```ini
# postgresql.conf
archive_mode = on
archive_command = 'pgbackrest --stanza=main archive-push %p'
```

`archive_command` sends each file of changes (WAL). They are what fills the time between two backups.

```bash
pgbackrest --stanza=main stanza-create
pgbackrest --stanza=main check
pgbackrest --stanza=main --type=full backup     # weekly
pgbackrest --stanza=main --type=incr backup     # daily
```

### The recovery

I inserted a row, wrote down the time, and two seconds later ran `delete from orders`. The table was at zero. I stopped the server and:

```bash
pgbackrest --stanza=main --delta --type=time \
  --target="2026-12-24 05:14:23+00" --target-action=promote restore
```

After starting, the table had its **2,000,001** rows, including the one inserted just before the error. It took 0.6 s, because `--delta` only copies again the files that changed.

Restore first on **another** server, if you can. In the meantime, new data may be arriving in the original.

### An incremental backup is not always small

I changed 1,000 rows, and the incremental backup had almost the size of the full one. By default, pgBackRest copies the entire file when any part of it changes, and a table is one file of up to 1 GB. In a large database, turn on `repo1-block=y` with `repo1-bundle=y`, to copy only the blocks.

### Watch over the sending

If `archive_command` fails, the database continues normally, the files accumulate on the disk, and your backup stops in time. I provoked this, and it is here that it appears:

```sql
select archived_count, failed_count, last_archived_time, last_failed_time
from pg_stat_archiver;
```

Create an alert for when `last_failed_time` is more recent than `last_archived_time`.

### A backup never tested is a hope

Every month, restore on another machine, by script, count the rows and write down the time. This time is your real recovery time.

## Trade-offs

- **Keep the copy outside the server,** and preferably in another account. A file next to the database disappears together with it.
- **Barman does the same job** and makes sense with one server taking care of several databases. Choose one.
- **Encrypt the repository** (`repo1-cipher-type`), and keep the key in another place: without it, the backup is useless.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 8, "Backup Management", recipes "Installing and configuring Barman", "Backing up a database with Barman", "Restoring a database with Barman", "Installing and configuring pgBackRest", "Backing up a database with pgBackRest", "Restoring a database with pgBackRest", p. 342-372](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [Barman Documentation](https://docs.pgbarman.org/) — doc
- [pgBackRest User Guide](https://pgbackrest.org/user-guide.html) — doc
- [PostgreSQL Documentation — Continuous Archiving and Point-in-Time Recovery (PITR)](https://www.postgresql.org/docs/current/continuous-archiving.html) — doc
