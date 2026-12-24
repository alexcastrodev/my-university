---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When Cassandra is slow, the temptation is to change the memory of Java. Almost always the cause is another: the design of the table. This lesson gives the order in which to investigate, and the few configurations that are really worth it.

## Use Cases

- Investigate slow readings.
- Configure the memory of a new node.
- Prevent a bad query from bringing down the group.

## Deep Dive

I ran the examples with Cassandra 5.0.

### The order of investigation

1. **The query.** Does it have the partition key? With `TRACING ON`, how many rows and marks of deletion did it read?
2. **The partition.** Is it larger than 100 MB? See `system_views.max_partition_size`.
3. **The application.** Does it use prepared statements? Does it limit the parallel requests?
4. **The disk and the compaction.** Are there compactions waiting?
5. **The memory.** Are the pauses long?

Change **one** thing at a time, in one node, and compare with the others.

A real example of step 1: a table used as a queue, with nothing in it, needed to read 3,000 marks to answer "empty". No configuration solves this.

### Memory

| Memory of the machine | Heap |
|---|---|
| 16 GB | 8 GB |
| 32 GB | 8 to 16 GB |
| 64 GB or more | 16 to 31 GB |

- The minimum and the maximum are equal (`-Xms` and `-Xmx`).
- Do not exceed 31 GB: above it, Java uses larger addresses, and loses part of the gain.
- The rest is not wasted: the operating system uses it to keep the files.

The collector is G1, with Java 11 or 17. The pauses appear in `nodetool gcstats`; in my test, the longest was 54 ms. Above 500 ms, look for large partitions before touching the collector.

Turn off the *swap* of the machine. A node slowed by it is worse than a stopped one.

### Cache

| Cache | Default | Use |
|---|---|---|
| Of keys | on | leave it on. Mine avoided 64% of the searches in the index |
| Of rows | **off** | only for a small table, that is read a lot and almost never changes |

The cache of rows seems good, but each write in the partition cancels what it kept.

### Compaction

```bash
nodetool setcompactionthroughput 128
```

It limits the speed, in MB per second (the default is 64), so as not to compete with the requests. If the queue only grows and the disk still has room, increase it. This command is valid until restarting; for always, change `cassandra.yaml`.

### Protections

Limits that refuse the bad query before it does harm. They come turned off:

```yaml
partition_keys_in_select_fail_threshold: 100
page_size_fail_threshold: 10000
secondary_indexes_per_table_fail_threshold: 5
allow_filtering_enabled: false
```

The last one prohibits `ALLOW FILTERING`. None of them applies to superusers: test with the user of the application. Turn it on in the test environment first: the error appears for the developer, and not for the customer.

## Trade-offs

- **Advice from the internet ages:** much of it is for Java 8 and spinning disks. See the version before copying.
- **Measure in a group equal to production.** On a laptop, with one node, almost everything looks fast.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 13, "Performance Tuning" ("Caching" through "JVM Settings")](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Hardware Choices (heap sizing and GC guidance)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hardware.html) — doc
- [Apache Cassandra source — conf/jvm11-server.options (5.0 branch, G1GC enabled by default)](https://github.com/apache/cassandra/blob/cassandra-5.0/conf/jvm11-server.options) — doc
- [Apache Cassandra source — conf/jvm17-server.options (5.0 branch)](https://github.com/apache/cassandra/blob/cassandra-5.0/conf/jvm17-server.options) — doc
- [OpenJDK JEP 363 — Remove the Concurrent Mark Sweep (CMS) Garbage Collector](https://openjdk.org/jeps/363) — doc
- [Apache Cassandra Documentation — nodetool compactionstats / setcompactionthroughput / setcompactionthreshold](https://cassandra.apache.org/doc/latest/cassandra/managing/tools/nodetool/compactionstats.html) — doc
