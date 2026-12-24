---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`postgres_fdw` makes a table from another server look local. It is very practical, and a small detail of the query makes it 23 times slower. This lesson shows how to notice this, and when dividing the data among servers (sharding) is worth it, which is much later than it seems.

## Use Cases

- Query another PostgreSQL without exporting files.
- Migrate data between servers with an `insert ... select`.
- Decide if it is time to divide the database.

## Deep Dive

I ran everything with PostgreSQL 17, with two servers and a remote table with 5 million rows.

### Connect

```sql
create extension postgres_fdw;

create server legacy foreign data wrapper postgres_fdw
  options (host '10.0.0.20', dbname 'erp');

create user mapping for app server legacy
  options (user 'reader', password '...');

create schema legacy;
import foreign schema public limit to (orders)
  from server legacy into legacy;
```

From then on, `select * from legacy.orders` works, also in a `join` with local tables. Use a remote user with only read permission: the password stays saved in the database.

### What travels through the network?

This is the only question that matters. `explain (verbose)` answers:

| Condition | Command sent to the other server | Time |
|---|---|---|
| `where v = 5` | `SELECT count(*) ... WHERE v = 5` | **142 ms** |
| `where v = (random() * 0 + 5)::int` | `SELECT v FROM t` | **3,338 ms** |

In the first, the other server counted, and sent one row. In the second, it sent the **5 million**, and the count was done here. The function `random()` can give a different result on each server, so PostgreSQL does not send it. The same happens with functions that you created.

A `join` of 100 local rows with the remote table also brought all of it: 3.2 seconds. The solution is to send the ids as a value:

```sql
select * from legacy.orders
where id = any (array(select order_id from local_list));
```

Verify the `Remote SQL` line again after each change.

### Two servers do not make one transaction

A command that writes here and there can be confirmed on one and fail on the other. For important data, write to only one place, and send to the other through a queue or replication.

### Before dividing the database

Sharding is putting part of the customers on each server. Before that, in this order:

1. Correct queries and indexes. It is almost always here.
2. A larger server. It costs less than months of work.
3. Replicas for reading.
4. Partitions, on the same server, for tables that grow by date.
5. Take the logs and events to another database.

### If it is necessary

Choose a key that is in **almost all** the queries, normally the customer (`tenant_id`). Then each request goes to only one server. What becomes difficult:

- `join` and totals among customers of different servers;
- a `unique` rule that is valid for everyone;
- moving a large customer to another server.

Do not write this by hand. The Citus extension does the division inside PostgreSQL. For the ids, use UUIDv7: each server creates its own, without conflict.

## Trade-offs

- **For frequent queries, copy the table** with logical replication or a materialized view. It is faster, and works when the other server falls.
- **Run `analyze` on the foreign tables,** or turn on `use_remote_estimate`. Without statistics, the plan is a guess.
- **Going back from sharding is as difficult as going.** Decide with numbers of growth, not with fear.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 14, "Data Distribution", p. 602-646](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [PostgreSQL Documentation — postgres_fdw](https://www.postgresql.org/docs/current/postgres-fdw.html) — doc
- [PostgreSQL Documentation — CREATE FOREIGN TABLE](https://www.postgresql.org/docs/current/sql-createforeigntable.html) — doc
- [PostgreSQL Documentation — IMPORT FOREIGN SCHEMA](https://www.postgresql.org/docs/current/sql-importforeignschema.html) — doc
- [Citus Documentation — What is Citus?](https://docs.citusdata.com/en/stable/get_started/what_is_citus.html) — doc
