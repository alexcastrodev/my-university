---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

repmgr promotes a copy of PostgreSQL when the main one falls. In my test, it took 6 seconds. But I turned the old one on again, and it came back **also as the main one**, accepting writes that were lost afterwards. This lesson assembles the group, causes the two failures, and shows the configuration that avoids the loss.

## Use Cases

- Exchange the main server automatically when it falls.
- Bring a server that fell back to the group.
- Compare with Patroni before choosing.

## Deep Dive

I ran everything with PostgreSQL 18 and repmgr 5.5, on three nodes.

### Assemble

```ini
# postgresql.conf, on all of them
shared_preload_libraries = 'repmgr'
wal_log_hints = on
wal_keep_size = '1GB'
synchronous_standby_names = 'ANY 1 (pg1, pg2, pg3)'
```

```ini
# /etc/repmgr.conf, on node 1
node_id=1
node_name='pg1'
conninfo='host=pg1 user=repmgr dbname=repmgr connect_timeout=2'
data_directory='/var/lib/postgresql/18/docker'
pg_bindir='/usr/lib/postgresql/18/bin'
failover=automatic
promote_command='repmgr standby promote -f /etc/repmgr.conf --log-to-file'
follow_command='repmgr standby follow -f /etc/repmgr.conf --log-to-file --upstream-node-id=%n'
reconnect_attempts=3
reconnect_interval=2
```

```bash
# on the first one, after allowing the user repmgr in pg_hba.conf
createuser -s repmgr
createdb -O repmgr repmgr
repmgr -f /etc/repmgr.conf primary register

# on the others, with PostgreSQL stopped and the data folder empty
repmgr -h pg1 -U repmgr -d repmgr -f /etc/repmgr.conf standby clone
pg_ctl start
repmgr -f /etc/repmgr.conf standby register

# on all: the service that watches
repmgrd -f /etc/repmgr.conf -d

repmgr -f /etc/repmgr.conf cluster show
```

### The main one falls

I killed the machine. After 6 seconds, one copy became the main one, and the other started to follow it. The time comes from `reconnect_attempts` × `reconnect_interval`. The default is 6 × 10: **one minute** stopped.

Too low, and a short failure of the network causes an unnecessary exchange.

### Problem 1: the old one comes back

I turned the old server on again. It does not know that it lost the position:

```text
 ID | Name | Role    | Status
----+------+---------+-----------
 1  | pg1  | primary | ! running
 2  | pg2  | primary | * running
```

A write in it was accepted. When returning it to the group, that row **was lost**. Therefore PostgreSQL should not start by itself when the machine turns on (`systemctl disable postgresql`). First see `cluster show`, and then make it return as a copy:

```bash
pg_ctl stop -m fast
repmgr -f /etc/repmgr.conf node rejoin \
  -d 'host=pg2 user=repmgr dbname=repmgr' --force-rewind
```

It undoes what only existed there, and follows the new one. On the first attempt it failed: `could not find previous WAL record`. The necessary files had already been deleted. With `wal_keep_size = '1GB'` it worked. If it fails, do `standby clone` again.

### Problem 2: the main one is isolated

```mermaid
sequenceDiagram
    participant O as Old primary
    participant S1 as Standby 1
    participant S2 as Standby 2
    Note over O: isolated from the network
    S1->>O: 3 attempts without an answer
    S1->>S1: becomes the primary
    S1->>S2: follow me
    Note over O,S1: two primaries accepting writes
```

It did not fall: it only lost the network with the others. The copies promoted a new one in 6 seconds, and the isolated one **continued accepting writes**. repmgr has a command to turn it off in this situation (`child_nodes_disconnect_command`): in my test, it did not act in 33 seconds.

What worked was `synchronous_standby_names`. A write is only confirmed when one of the copies has received it:

| | Without it | With `ANY 1` |
|---|---|---|
| Isolated main one | confirms, and loses afterwards | **confirms nothing** |
| Old one that came back | confirms, and loses afterwards | **confirms nothing** |

The price: each write waits for the network, and with all the copies down nothing is written. With three nodes, one can fall without anybody noticing.

### Who tells the application

repmgr does not change the address. Three ways:

- The connection text with all of them: `host=pg1,pg2,pg3 target_session_attrs=read-write`. The simplest.
- HAProxy or PgBouncer in front.
- A virtual address, exchanged by the `promote_command`.

### Only two servers?

Then a copy cannot distinguish "it fell" from "I am isolated". Place a third one, small, only to vote: the *witness* (`repmgr witness register`).

## Trade-offs

- **For a new group, look at Patroni first.** It uses etcd to have a single main one, and the isolated one lowers itself. In Kubernetes, CloudNativePG.
- **Replication is not a backup.** A `DROP TABLE` reaches the three. Have pgBackRest too.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 9, "High Availability with repmgr", p. 384-431](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [repmgr Documentation](https://repmgr.org/docs/current/index.html) — doc
- [repmgr — standby clone](https://repmgr.org/docs/current/repmgr-standby-clone.html) — doc
- [repmgr — witness register](https://repmgr.org/docs/current/repmgr-witness-register.html) — doc
- [repmgrd — automatic failover daemon](https://www.repmgr.org/docs/current/repmgrd-overview.html) — doc
