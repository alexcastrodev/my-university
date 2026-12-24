---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Before choosing servers, answer two questions: how much data can you lose, and how long can you be stopped? They are called **RPO** and **RTO**. This lesson transforms the answers into configurations, with the times that I measured.

## Use Cases

- Decide if a daily backup is enough.
- Explain to the business what each level costs.
- Discover if your real recovery time fits the promise.

## Deep Dive

I measured everything with PostgreSQL 17, with small databases and on the same machine. Use the numbers to compare, and measure yours.

### RPO: how much can you lose?

| What you have | You lose, at most |
|---|---|
| `pg_dump` every night | one day |
| Backup with the WAL files sent | the last file not yet sent |
| Asynchronous replica | the last moments, normally milliseconds |
| Synchronous replica | nothing, if one server survives |

`archive_timeout = 60s` limits the second line to about one minute, even with few writes.

Notice that a replica does not protect against a `delete` without a `where`: it copies the error. You need **both**, a replica and a backup.

### RTO: how long can you be stopped?

| Event | Time without writes in my test |
|---|---|
| Restart for a minor update | 0.8 s |
| Planned exchange with Patroni | 1.4 s |
| Primary killed, Patroni decides by itself | **23 s** |
| Restore the backup after an error | 0.6 s, with 2 million rows |

The last one grows with the size. Copying 1 TB at 200 MB/s takes 1 hour and 23 minutes, before applying the changes. And without automation, add the time for someone to wake up, understand and decide. This is almost always the largest part.

### What zero loss costs

With a synchronous replica, each commit waits for the other server. On the same machine, I went from 13,804 to 9,076 commits per second. Between cities, each commit also pays the trip of the network.

And with only one synchronous replica, when it stops, the writes stop too. Use two, and accept the answer of any one:

```ini
synchronous_standby_names = 'ANY 1 (r1, r2)'
```

It can also be by transaction. The payment waits, and the access log does not:

```sql
begin;
set local synchronous_commit = off;
insert into access_log (path) values ('/home');
commit;
```

### Write it in a table

For each system, one line: how much it can lose, how long it can stop, what guarantees this today, and the **date of the last test**. An empty date means that nobody knows the answer.

## Trade-offs

- **Zero is the most expensive number.** Ask how much one hour stopped costs before asking for it.
- **Not everything needs the same level.** Orders and reports may have different answers.
- **The database is only one part.** If the application takes 5 minutes to start, the 23 seconds do not matter.

## Documentation Links

- [PostgreSQL 12 High Availability Cookbook, 3rd Edition (Packt, 2020) — Chapter 1: "Architectural Considerations", p. 8-15](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [PostgreSQL Documentation — Synchronous Replication (synchronous_standby_names, quorum commit)](https://www.postgresql.org/docs/current/warm-standby.html#SYNCHRONOUS-REPLICATION) — doc
- [PostgreSQL 17 Release Notes — Incremental backup (pg_basebackup, pg_combinebackup)](https://www.postgresql.org/docs/17/release-17.html) — doc
