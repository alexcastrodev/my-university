---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

One stuck connection can stop the entire application. PostgreSQL has two commands to remove it, and one of them answers "true" even when it did nothing. This lesson shows which one to use, how to find the correct connection, and how to configure limits so that you do not need to do this by hand.

## Use Cases

- Stop a very heavy query.
- Release a table locked by a forgotten transaction.
- Configure automatic limits.

## Deep Dive

I ran everything with PostgreSQL 17.

### Find the culprit

```sql
select pid, state, usename, application_name,
       age(now(), xact_start) as transaction_open_for,
       pg_blocking_pids(pid)  as blocked_by,
       left(query, 80)        as query
from pg_stat_activity
where backend_type = 'client backend' and pid <> pg_backend_pid()
order by xact_start nulls last;
```

In my test, it showed:

| pid | state | blocked_by | query |
|---|---|---|---|
| 283 | **idle in transaction** | {} | `update ... where bid=1` |
| 291 | active | {283} | `update ... where bid=1` |

Whoever looks slow is 291, but the problem is 283: it did an update, did not do a `commit`, and is doing nothing. Always look for who is in `blocked_by` of the others and is not waiting for anyone.

### Two commands

| | `pg_cancel_backend(pid)` | `pg_terminate_backend(pid)` |
|---|---|---|
| What it does | cancels the current query | closes the connection |
| The application | receives an error in the query | loses the connection |
| `idle in transaction` | **does nothing** | solves it |

I ran `pg_cancel_backend(283)`: it answered `true`, and the connection continued there, with the lock. There was no query to cancel. `true` only means "the signal was sent".

```sql
select pg_cancel_backend(291);            -- try this first, for a slow query
select pg_terminate_backend(283, 5000);   -- waits up to 5 s and says if it ended
```

With `terminate`, the transaction is undone, and 291 continued immediately. Undoing a very large transaction is fast in PostgreSQL, but it leaves dead rows for the `vacuum`.

### Never use `kill -9`

Killing the process by the operating system makes PostgreSQL **restart everything**, to protect the shared memory: all the connections fall. The functions above send the correct signal.

### Several at once

```sql
select pid, pg_terminate_backend(pid)
from pg_stat_activity
where state = 'idle in transaction'
  and state_change < now() - interval '10 minutes'
  and usename = 'app';
```

Run it first without the function, to see the list. A backup or a replication connection must not be on it.

### Prevent it

```sql
alter role app set idle_in_transaction_session_timeout = '60s';
alter role app set statement_timeout = '30s';
alter role app set lock_timeout = '5s';
```

With the first one at 1 second, my forgotten transaction ended by itself, with the message `terminating connection due to idle-in-transaction timeout`. PostgreSQL 17 also has `transaction_timeout`, for the total time.

## Trade-offs

- **The connection returns if the application is the cause.** Look for a `commit` missing in an error path, or a call to an external API within the transaction.
- **Limits per role are safer than global ones:** a migration or a report may need more time.
- **The application needs to handle a lost connection.** Test this before the day of the problem.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Terminating rogue connections", p. 111-114 — doc
- [PostgreSQL Documentation — System Administration Functions (pg_cancel_backend, pg_terminate_backend)](https://www.postgresql.org/docs/current/functions-admin.html) — doc
- [PostgreSQL Documentation — The Cumulative Statistics System (pg_stat_activity)](https://www.postgresql.org/docs/current/monitoring-stats.html) — doc
- [PostgreSQL Documentation — Resource Consumption (statement_timeout, idle_in_transaction_session_timeout, idle_session_timeout, transaction_timeout)](https://www.postgresql.org/docs/current/runtime-config-client.html) — doc
