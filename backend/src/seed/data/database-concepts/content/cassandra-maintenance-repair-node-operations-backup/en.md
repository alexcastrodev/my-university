---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

A Cassandra in production asks for three tasks: repair, exchange of nodes and backup. In my test, I emptied a table and brought back the 500 rows with a copy; and I tried to remove a node, and it refused until I corrected the configuration. This lesson shows the commands, in the correct order.

## Use Cases

- Assemble the maintenance calendar.
- Replace a server that broke.
- Recover a table deleted by mistake.

## Deep Dive

I ran everything with Cassandra 5.0 and three nodes.

### Repair: every week

```bash
nodetool repair -pr app
```

Run it in **each** node, one at a time. `-pr` makes each one take care only of its part, without repeating work. A node that had lost 200 rows recovered all of them.

The deadline is `gc_grace_seconds`: 10 days. If you exceed it, a deleted piece of data can return. Cassandra Reaper does this for you.

### Nodes

| Situation | Command |
|---|---|
| Add | start the new node with the *seeds* of the group; then, `nodetool cleanup` in the old ones |
| Remove one that works | `nodetool decommission`, **in it** |
| Remove one that died | `nodetool removenode <id>`, in another |
| Replace one that died | start the new one with `-Dcassandra.replace_address_first_boot=<old ip>` |

Replacing is better than removing and adding: the data moves only once.

I tried to remove one of three nodes, with three copies:

```text
Unsupported operation: Not enough live nodes to maintain replication factor
```

I needed first to reduce the copies to 2, also in the keyspaces of the system. Then it left, and a reading with `ALL` found the 500 rows. Do not use the option of forcing: it leaves the data with fewer copies than you asked for.

### Backup

A copy is instantaneous: as the files never change, it only creates links to them.

```bash
nodetool snapshot -t before-change app
nodetool listsnapshots
```

Four cautions:

- It is of **one node**. Run it in all.
- It stays **on the same disk**. Copy it to another place, such as S3, or it does not protect from the loss of the machine.
- Keep the design of the tables too: `cqlsh -e "DESCRIBE KEYSPACE app"`.
- It prevents the old files from being deleted: the disk fills up. Delete with `nodetool clearsnapshot`.

Cassandra makes one by itself before `TRUNCATE` and `DROP` (`auto_snapshot`). It saved many people.

### Recover

I emptied the table, and in each node:

```bash
nodetool import app orders /backup/app/orders
```

The 500 rows returned. The folder needs to belong to the user `cassandra`, and the table needs to exist with the same design.

To another group, with a different number of nodes, use `sstableloader`: it sends each row to the correct owner. Medusa automates all of this, with the copies in the cloud.

**Practice every month.** Recover in a test group, and count.

### Update the version

One node at a time: `nodetool drain`, stop, exchange, start, wait for `UN`. Do not do repairs nor change tables in the middle. At the end, `nodetool upgradesstables`. Never skip a large version.

## Trade-offs

- **A copy per day loses up to one day.** Incremental copies (`incremental_backups`) reduce this, and occupy more disk.
- **Three copies are not a backup:** a `DELETE` by mistake reaches the three.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 12, "Maintenance" (Repair through Backup and Recovery)](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Repair](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html) — doc
- [Apache Cassandra Documentation — Adding, Replacing, Moving and Removing Nodes](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/topo_changes.html) — doc
- [Apache Cassandra Documentation — Backups](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/backups.html) — doc
- [Apache Cassandra Documentation — Bulk Loading (sstableloader)](https://cassandra.apache.org/doc/latest/cassandra/managing/tools/sstable/sstableloader.html) — doc
- [Apache Cassandra Documentation — cassandra.yaml Configuration Reference (max_hint_window, gc_grace_seconds, auto_snapshot, incremental_backups)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) — doc
- [CASSANDRA-10302 — Track repair state for more reliable repair](https://issues.apache.org/jira/browse/CASSANDRA-10302) — doc
- [TLP / Cassandra Reaper](http://cassandra-reaper.io/) — doc
