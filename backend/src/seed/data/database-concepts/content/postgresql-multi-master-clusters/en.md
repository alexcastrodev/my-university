---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Two servers that accept writes and exchange the changes seem perfect: no stop, and each user writes nearby. I assembled one, sold the same product in both at the same time, and the stock became **wrong forever, without any error**. This lesson shows why, and what to use instead.

## Use Cases

- Evaluate a proposal of "active-active".
- Understand what a write conflict is.
- Know in which cases it really works.

## Deep Dive

I tested with two PostgreSQL 17, only with what comes in it.

```mermaid
flowchart LR
    U1[Lisbon] -->|writes| A[(A)]
    U2[Porto] -->|writes| B[(B)]
    A <-->|changes| B
```

### It is possible to assemble

Since PostgreSQL 16, logical replication has `origin = none`, which prevents a change from going back and forth forever:

```sql
-- on A (and the opposite on B)
create publication p for all tables;

create subscription from_b
  connection 'host=b dbname=app user=replicator'
  publication p
  with (origin = none, copy_data = false);
```

An `update` on A arrived at B, and the changes go in both directions. So far, everything works.

### Two sales at the same time

The stock was 101. At the same time, before the changes were exchanged, A sold 30 and B sold 50:

| | Expected | What remained |
|---|---|---|
| Server A | 21 | **51** |
| Server B | 21 | **71** |

What travels is the final value of the row, and not "subtract 30". Each one wrote the value of the other on top of its own. The two are wrong, **are different from each other**, and will remain so. The log of both had no errors.

### Two registrations with the same e-mail

I inserted `ana@x` in both, with different ids. The two were accepted, because each one only looks at its own `unique`. When exchanging:

```text
ERROR:  duplicate key value violates unique constraint "u_email_key"
```

The replication stopped. Another row, without any problem, also did not arrive, because the queue waits for the conflict to be resolved by hand.

### What the tools do

| | How it solves |
|---|---|
| pgEdge Spock, EDB PGD | rules: the most recent wins, or it adds the differences |
| PostgreSQL 18 | records more types of conflict, but you still resolve them |
| CockroachDB, YugabyteDB, Spanner | a vote for each write: no conflict, but slower |

"The most recent wins" keeps the two equal, but **loses one of the writes**. For a stock, this is still an error.

### When it works

When the same row is never written in two places:

- each customer belongs to **one** region, and only writes there;
- only new rows, with ids that do not collide (UUIDv7), such as events and measurements.

### What almost everyone needs

| You want | Use |
|---|---|
| Not to stop in a failure | one primary and a replica, with Patroni: 23 s in my test |
| Not to stop in a maintenance | planned exchange: 1.4 s |
| Fast reading far away | replicas in each region |
| More writes than one server can handle | divide by customer (sharding) |

## Trade-offs

- **It does not multiply the capacity to write.** Each server needs to apply the writes of all of them.
- **Changing a table becomes difficult:** the structure is not replicated, and needs to change on all the servers in the right order.
- **If someone proposes it, ask:** "what happens if two people buy the last item?".

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 1, "Architectural Considerations", recipes "Incorporating multi-master" and "Leveraging multi-master", p. 34-41 — doc
- [PostgreSQL Documentation — Logical Replication](https://www.postgresql.org/docs/current/logical-replication.html) — doc
- [PostgreSQL Documentation — Conflict Detection and Logging in Logical Replication](https://www.postgresql.org/docs/current/logical-replication-conflicts.html) — doc
- [EDB Postgres Distributed (PGD) Documentation](https://www.enterprisedb.com/docs/pgd/latest/) — doc
- [pgEdge — Spock multi-master engine re-licensed to the PostgreSQL License](https://www.pgedge.com/blog/pgedge-goes-open-source) — doc
