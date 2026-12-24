---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A node stayed out for some seconds, and came back without a part of the data. Who corrects it? Cassandra has three mechanisms, and one of them depends on you. In my test, without the third, a **deleted** piece of data came back. This lesson shows how a reading works, and why repair is mandatory.

## Use Cases

- Understand why a reading is slow.
- Schedule the repair of a group.
- Explain a deleted row that reappeared.

## Deep Dive

I ran everything with Cassandra 5.0 and three nodes.

### A reading

```mermaid
sequenceDiagram
    participant A as Application
    participant C as Coordinator
    participant N1 as Node 1
    participant N3 as Node 3
    A->>C: read with QUORUM
    C->>N1: send the data
    C->>N3: send only a summary
    N3-->>C: the summary is different
    C->>N3: send the data too
    C->>N3: here is the most recent value
    C-->>A: the most recent value
```

The coordinator asks one node for the data, and the others only for a summary. If they agree, it answers. If not, it compares the dates, returns the most recent and corrects the late one.

Within each node, the row may be divided into several files (*SSTables*). It joins the memory and the files. To not open all of them, each one has a filter that says "certainly not here". Therefore reading costs more than writing, and gets worse with many files.

### The three corrections

**1. Hints.** When a node is down, the coordinator keeps a note of what it lost, and delivers it when it returns. I stopped a node, wrote, and when it returned everything was there. The notes are valid for 3 hours: if it stays out longer, they are not enough.

**2. Correction when reading.** I turned off the hints, and repeated:

| Reading through the node that was late | Found |
|---|---|
| With `ONE` | 1 of 8 |
| One time with `QUORUM` | the correct value |
| With `ONE`, afterwards | **8 of 8** |

But it only corrects what someone reads.

**3. Repair.** It compares everything, and copies what is missing:

```bash
nodetool repair -pr app
```

A node had lost 200 writes: it had 4 rows, and afterwards 204.

### The deleted data that came back

1. A node stopped.
2. I deleted a row. The two alive saved the deletion mark.
3. The deadline of the mark passed, and it was removed from the disk.
4. The node returned, still with the old row.

```text
 id | v
----+-------
  1 | alive
```

The row **came back**, in all the readings. The two did not know that it had been deleted: for them, it was new data.

This deadline is `gc_grace_seconds`, 10 days by default (I used 5 seconds). Therefore the rule:

- Run `repair` in all the nodes **at least once every 10 days**. Once a week is common.
- A node that was out for more than 10 days does not return: delete its data and make it enter as new.

Tools such as Cassandra Reaper do this by schedule, in small parts.

## Trade-offs

- **Repair uses disk and network.** Run it outside the peak, one node at a time.
- **Without deletions nor TTL,** the risk of the data that returns does not exist, but the difference between the copies does.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 9, "Writing and Reading Data" (Reading), p. 305-328](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Reads](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#reads) — doc
- [Apache Cassandra Documentation — Read Repair](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#read-repair) — doc
- [Apache Cassandra Documentation — Read Repair (table read_repair option, monotonic quorum reads)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/read_repair.html) — doc
- [Apache Cassandra Documentation — cassandra.yaml configuration (read_request_timeout)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) — doc
- [Apache Cassandra Documentation — CQL SELECT statement and WHERE restrictions](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html#select-statement) — doc
- [DataStax Java Driver — Paging](https://docs.datastax.com/en/developer/java-driver/latest/manual/core/paging/) — doc
- [CASSANDRA-13910 — Remove read_repair_chance / dclocal_read_repair_chance](https://issues.apache.org/jira/browse/CASSANDRA-13910) — doc
