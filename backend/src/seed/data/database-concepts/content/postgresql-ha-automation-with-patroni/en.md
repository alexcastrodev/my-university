---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

PostgreSQL knows how to replicate, but does not promote a replica by itself. Patroni does this: it stays beside each server, decides together with the others, and exchanges the primary when it fails. This lesson assembles a cluster of three, and measures four failures.

## Use Cases

- Have automatic exchange on your own machines.
- Do maintenance without a long stop.
- Know how long your users will wait in each failure.

## Deep Dive

I tested with three PostgreSQL 17, Patroni 5.0 and three etcd.

### The parts

- **etcd** keeps who is the primary. It needs three, to have a majority.
- **Patroni** runs on each server, starts and stops PostgreSQL, and renews the key in etcd.
- **The application** finds the primary through the driver or HAProxy (see `postgresql-quorum-and-connection-indirection`).

### Configure

One file per server. Only the names and addresses change:

```yaml
# /etc/patroni/p1.yml
scope: orders
name: p1
restapi:
  listen: 0.0.0.0:8008
  connect_address: 10.0.0.11:8008
etcd3:
  hosts: 10.0.0.11:2379,10.0.0.12:2379,10.0.0.13:2379
bootstrap:
  dcs:
    ttl: 30
    loop_wait: 10
    retry_timeout: 10
    maximum_lag_on_failover: 1048576
    postgresql:
      use_pg_rewind: true
      use_slots: true
  initdb:
    - encoding: UTF8
    - data-checksums
postgresql:
  listen: 0.0.0.0:5432
  connect_address: 10.0.0.11:5432
  data_dir: /var/lib/postgresql/17/main
  bin_dir: /usr/lib/postgresql/17/bin
  pg_hba:
    - local all all peer
    - host replication replicator 10.0.0.0/24 scram-sha-256
    - host all all 10.0.0.0/24 scram-sha-256
  authentication:
    superuser: {username: postgres, password: CHANGE}
    replication: {username: replicator, password: CHANGE}
    rewind: {username: rewind, password: CHANGE}
```

Start the first one. It creates the database. When starting the others, they copy from it by themselves. In my test, the three were ready in about one minute, without any `pg_basebackup` by hand.

Disable the PostgreSQL service of the system. From now on, only Patroni starts and stops it.

### Four failures, measured

In the first two tests, a program inserted rows all the time:

| What I did | What happened |
|---|---|
| Planned exchange (`switchover`) | **1.4 s** without writing |
| Killed the primary | **23 s** without writing, another took over by itself |
| Cut the network of the primary | it stopped accepting writes, and only then another took over |
| Turned off 2 of the 3 etcd | **all became read-only** in less than 20 s |

The 23 seconds come from `ttl: 30`: the others wait for the key to expire, to be sure. When the dead server returned, it entered as a replica, without anyone doing anything.

The last line is surprising: without etcd, the database does not write. Take care of it as you take care of the database.

### Day to day

```bash
patronictl -c /etc/patroni/p1.yml list
patronictl -c /etc/patroni/p1.yml switchover        # planned exchange
patronictl -c /etc/patroni/p1.yml edit-config       # change for all of them
patronictl -c /etc/patroni/p1.yml restart orders p2
patronictl -c /etc/patroni/p1.yml pause             # emergencies: stops deciding
```

```text
| p1 | Replica | streaming |  2 |
| p2 | Leader  | running   |  2 |
| p3 | Replica | streaming |  2 |
```

The last column is the timeline: it increases at each exchange.

### Do not edit `postgresql.conf`

Patroni rewrites the file. Change with `edit-config`, and it applies to everyone. The `bootstrap` section only works on the **first** start: changing it later has no effect.

### Do not lose any commit

By default, the replication is asynchronous, and an exchange by failure can lose the last commits. `synchronous_mode: true` makes Patroni choose a synchronous replica, and only promote whoever has everything. It costs time in each commit (see `postgresql-rpo-rto-planning`).

## Trade-offs

- **In the cloud, prefer the managed service.** It does this, and someone else wakes up.
- **On Kubernetes, use an operator,** such as CloudNativePG. It does the same job, without a separate etcd.
- **There are more parts to take care of:** certificates, updates and monitoring of etcd and of Patroni. For a system that can stop for an hour, a replica and a page with instructions are enough.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 10, "High Availability with Patroni", p. 433-475](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [Patroni Documentation](https://patroni.readthedocs.io/en/latest/) — doc
- [Patroni — YAML Configuration Settings](https://patroni.readthedocs.io/en/latest/yaml_configuration.html) — doc
- [Patroni — Running Patroni on Kubernetes](https://patroni.readthedocs.io/en/latest/kubernetes.html) — doc
- [etcd Documentation](https://etcd.io/docs/latest/) — doc
