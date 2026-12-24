---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Cassandra shows a lot of numbers, and few matter every day. This lesson chooses those that warn of a problem before the user does, and shows two ways of reading them: the command `nodetool`, and tables that you read with a common `SELECT`.

## Use Cases

- Look at a slow group, and know where to start.
- Choose the alerts.
- Find a partition that is too large.

## Deep Dive

I ran everything with Cassandra 5.0.

### First: is everyone alive?

```bash
nodetool status
```

`UN` is good. `DN` is a node down. Run it in more than one: each one shows **its own** view, and if they disagree, the problem is the network.

### The commands of every day

| Question | Command |
|---|---|
| Is a queue growing? | `nodetool tpstats` |
| Is the compaction late? | `nodetool compactionstats` |
| How are the times of a table? | `nodetool tablehistograms app readings` |
| Size, files, marks of deletion | `nodetool tablestats app.readings` |
| Memory and cache | `nodetool info` |
| Times of the requests, with the network | `nodetool proxyhistograms` |

In my small group, the last one showed writes of 0.5 ms and readings of 0.8 ms at 50%, and 4.8 and 4.0 ms at 99%. Always look at the 99%: the average hides the slow requests.

### With a `SELECT`

The *virtual tables* show the same, without `nodetool`:

```sql
SELECT name, active_tasks, pending_tasks, blocked_tasks
FROM system_views.thread_pools;

SELECT * FROM system_views.max_partition_size;

SELECT address, driver_name, driver_version, request_count
FROM system_views.clients;
```

The second finds partitions that are too large. The third says which applications are connected, and with which version of the driver: useful before an update. There are 43 of these tables. Each one only speaks of the node that answered.

### The alerts

| Alert | Why |
|---|---|
| Node down for more than 5 minutes | after 3 hours, it needs repair |
| Disk above 50 to 60% | the compaction needs space |
| Pending compactions growing for one hour | the disk cannot keep up |
| Dropped messages (`Dropped`) greater than zero | the node is overloaded |
| 99% of reading above the agreed | the user already feels it |
| Pauses of the garbage collector above 500 ms | the others may think that it died |
| Last repair more than 7 days ago | risk of deleted data returning |

For graphs, expose the metrics to Prometheus with an agent, such as the JMX Exporter.

### Which query is slow?

For one, turn on `TRACING ON` in `cqlsh`: it shows each step, in each node. For all, `debug.log` records the ones that take more than 500 ms. And `system.log` warns about those that read too many marks of deletion:

```text
Read 0 live rows and 3000 tombstone cells for query SELECT * FROM app.queue ...
(see tombstone_warn_threshold)
```

A warning like this points to the table with too many deletions. Search the log for `WARN` once a week.

## Trade-offs

- **`tracing` weighs.** In production, turn it on for few requests.
- **The histograms return to zero** when restarting: keep the history in another place.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 11, "Monitoring" ("Monitoring Cassandra with JMX" through "Logging")](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — nodetool](https://cassandra.apache.org/doc/latest/cassandra/managing/tools/nodetool/nodetool.html) — doc
- [Apache Cassandra Documentation — Virtual Tables](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/virtualtables.html) — doc
- [Apache Cassandra Documentation — Monitoring (metrics, JMX, Dropwizard)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/metrics.html) — doc
- [Apache Cassandra Documentation — logback.xml file and logging configuration](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_logback_xml_file.html) — doc
- [Apache Cassandra Blog — Announcing Apache Cassandra 5.0](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Announcement.html) — doc
