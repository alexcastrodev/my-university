---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Each PostgreSQL connection is a process, and the quantity is limited. With several instances of the application, the limit ends quickly. PgBouncer receives hundreds of clients and uses few real connections. This lesson measures the gain, and shows what **stops working** when you put it in the middle.

## Use Cases

- Solve the error `too many clients already`.
- Prepare the database for many instances or for serverless functions.
- Send the writes to the correct server after a failure.

## Deep Dive

I ran everything with PostgreSQL 17, with a limit of 60 connections, and PgBouncer 1.26.

### The gain

| Test | Directly | With PgBouncer, 10 real connections |
|---|---|---|
| 100 clients | **error**, `too many clients already` | 47,943 queries per second |
| 50 clients, opening a connection for each query | 2,494 per second | 6,959 per second |

A hundred clients shared 10 connections. This works because each query is short: the connection is free most of the time.

### The configuration

```ini
[databases]
app = host=10.0.0.10 port=5432

[pgbouncer]
listen_port = 6432
pool_mode = transaction
max_client_conn = 1000
default_pool_size = 10
max_prepared_statements = 100
```

`pool_mode` decides when the connection returns to the pool:

| Mode | Returns | For |
|---|---|---|
| `session` | when the client disconnects | full compatibility, little gain |
| `transaction` | at the end of each transaction | the common choice |

### What breaks in `transaction` mode

The next transaction can use another connection, and what you left in the previous one stays for **someone else**. I ran `set work_mem = '77MB'` in one client. Another client, right afterwards, asked for the value: **77MB**.

| Do not use | Exchange for |
|---|---|
| `set ...` | `set local ...`, inside the transaction |
| `pg_advisory_lock` | `pg_advisory_xact_lock` |
| `listen` | a direct connection |
| temporary table between transactions | everything in one transaction |

The case of `set` is serious if you use it to say who the current customer is, in row-level security: one customer can see the data of another. With `set local`, the value ended with the transaction in my test.

Prepared statements, which used to be a problem, work since version 1.21, with `max_prepared_statements` greater than zero. In my test: 45,350 per second, without errors.

### How many connections?

Begin with twice the number of processor cores. More connections than this usually only create a queue inside the database. Remember to add up: 10 instances with a pool of 20 are 200 connections, before any PgBouncer.

### And if the server changes?

PgBouncer does not know which server is the primary. HAProxy verifies this every 3 seconds, by asking Patroni:

```text
listen postgres_write
    bind *:5000
    option httpchk GET /primary
    http-check expect status 200
    default-server inter 3s fall 3 rise 2 on-marked-down shutdown-sessions
    server pg1 10.0.0.10:5432 check port 8008
    server pg2 10.0.0.11:5432 check port 8008
```

Only the primary answers 200 in `/primary`. After a failure, the new connections go to the new server. For reading, create another entry with `GET /replica`.

## Trade-offs

- **If the application has only one instance, its own pool is enough** (HikariCP, for example).
- **PgBouncer becomes one more point of failure.** Have two, or put one beside each application.
- **Migrations and backups must connect directly,** without passing through the pool.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 4, "Proxy and Pooling Resources"](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [HAProxy Configuration Manual](https://cbonte.github.io/haproxy-dconv/) — doc
- [PgBouncer Configuration Reference](https://www.pgbouncer.org/config.html) — doc
- [PgBouncer FAQ](https://www.pgbouncer.org/faq.html) — doc
