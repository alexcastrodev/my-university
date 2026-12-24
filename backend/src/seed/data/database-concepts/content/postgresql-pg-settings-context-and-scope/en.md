---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You changed a setting and nothing happened. Maybe it asks for a restart, or maybe another place has priority. This lesson shows how to discover when a change begins to be valid, where the current value came from, and how to not leave an error waiting for the next restart.

## Use Cases

- Discover if a change asks for a restart.
- Understand why the value in the file is not the one in use.
- Change a setting for only one user or one query.

## Deep Dive

I ran everything with PostgreSQL 17.

### When does it begin to be valid?

The column `context` of `pg_settings` answers:

| `context` | How to apply | Quantity |
|---|---|---|
| `user` | `set`, in the session itself | 145 |
| `sighup` | `select pg_reload_conf()` | 100 |
| `postmaster` | **restart** the server | 67 |
| `superuser` | `set`, with permission | 51 |

### Change

```sql
alter system set work_mem = '16MB';
select pg_reload_conf();
```

Before the `reload`, `show work_mem` still answered 4MB. `alter system` writes in the file `postgresql.auto.conf`, which has priority over `postgresql.conf`. This explains many cases of "I edited the file and nothing changed".

### What is waiting for a restart?

I changed `max_connections` to 50. The `reload` gave no error, and the value continued at 100:

```sql
select name, setting, unit, context, source, pending_restart
from pg_settings
where name in ('work_mem', 'max_connections');
```

`pending_restart` was true. Look at this column after each change: the new value will enter on the next restart, perhaps months later, when nobody remembers anymore.

### Where did this value come from?

The most specific place wins, in this order:

1. `set local`, only in this transaction;
2. `set`, only in this session;
3. `alter role ... in database ... set`;
4. `alter role ... set`;
5. `alter database ... set`;
6. `postgresql.auto.conf`;
7. `postgresql.conf`.

With 16MB in the file and `alter role ... set work_mem = '32MB'`, the new session answered 32MB. The column `source` shows the origin: it said `user`.

The settings per user are very useful. For example, a time limit only for the reports:

```sql
alter role reports set statement_timeout = '30s';
```

It is valid for the **new** connections. The ones already open, including those of a pool, continue with the old value.

### Verify before restarting

An invalid value in a file can prevent the server from starting. Check first:

```sql
select name, setting, error, applied, sourcefile, sourceline
from pg_file_settings
where error is not null or not applied;
```

A line that another file replaces also appears with `applied` false. A line with `error` and the text `setting could not be applied` is one that needs a restart, or that is wrong. `alter system` verifies the value on the spot: `'16XB'` was refused.

## Trade-offs

- **`alter system` does not go through the Git repository.** If you keep the configuration as code, use only the files.
- **To undo, use `alter system reset name`** and `reload`.
- **Since PostgreSQL 15, you can give permission for only one setting,** with `grant set on parameter`.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Configuration – managing scary settings", p. 97-100 — doc
- [PostgreSQL Documentation — pg_settings](https://www.postgresql.org/docs/current/view-pg-settings.html) — doc
- [PostgreSQL Documentation — Setting Parameters (SIGHUP, ALTER SYSTEM, pg_reload_conf)](https://www.postgresql.org/docs/current/config-setting.html) — doc
- [PostgreSQL Documentation — GRANT (SET / ALTER SYSTEM ON PARAMETER)](https://www.postgresql.org/docs/current/sql-grant.html) — doc
- [PostgreSQL Documentation — pg_parameter_acl](https://www.postgresql.org/docs/current/catalog-pg-parameter-acl.html) — doc
