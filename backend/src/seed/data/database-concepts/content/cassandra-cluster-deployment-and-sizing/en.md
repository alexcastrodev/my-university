---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

How many servers does your Cassandra need? The answer comes from three calculations: disk, traffic and failure. This lesson does the three with one example, and shows the configuration that you should not leave for later.

## Use Cases

- Estimate the cost before deciding for Cassandra.
- Assemble the first group in production.
- Prepare a second data center.

## Deep Dive

The behavior in failures I tested with Cassandra 5.0 and three nodes. The hardware recommendations come from the documentation.

### 1. By disk

Example: 2 TB of data, before the copies.

| Step | Calculation | Result |
|---|---|---|
| With 3 copies | 2 × 3 | 6 TB |
| With half of the disk free | 6 × 2 | 12 TB |
| With 2 TB of disk per node | 12 ÷ 2 | **6 nodes** |

Compression helps, but depends on your data: mine, of repeated texts, reduced to 15%. Measure with a sample, and do not count on it before.

Keep up to 1 or 2 TB of data per node. With more, replacing a node that broke takes days.

### 2. By traffic

There is no number that serves for everyone. Run the test that comes with it, `cassandra-stress`, with **your** table, in a group equal to that of production. Double the nodes, and see if the capacity doubles.

### 3. By failure

| Nodes (RF 3) | One falls | Two fall |
|---|---|---|
| 3 | `QUORUM` works | stops |
| 6, in 3 zones | works | works, if they are in the same zone |

Start with **three nodes, in three zones**, and grow in groups of three.

With only three, you cannot remove one and maintain three copies. I tried, and it refused:

```text
Not enough live nodes to maintain replication factor
```

### The machine

| | Production |
|---|---|
| Memory | 32 GB or more |
| CPU | 8 cores or more |
| Disk | local SSD (NVMe). Never a network folder |
| Network | the nodes close to each other, in a private network |

### The copies

```sql
CREATE KEYSPACE app WITH replication = {
  'class': 'NetworkTopologyStrategy', 'lisbon': 3, 'dublin': 3
};
```

Two data centers, three copies in each. The application uses `LOCAL_QUORUM`, and only talks to the closest one. If an entire one falls, point to the other.

When increasing the number of copies, Cassandra warns: **run a full repair afterwards**. Without this, the new copies are empty.

Do the same with the keyspace `system_auth`, where the users are: with a single copy, one node down prevents the login.

### Ports

| Port | Who needs it |
|---|---|
| 9042 | your application |
| 7000, 7001 | only the other nodes |
| 7199 | only the machine itself: it gives total control |

None of them on the internet.

## Trade-offs

- **In Kubernetes,** use K8ssandra, which takes care of repairs and copies. It is not simpler than a machine: it is more automatic.
- **Without a team to operate it,** consider a managed service: Astra DB, Amazon Keyspaces or Azure.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 10, "Configuring and Deploying Cassandra" (Planning a Cluster Deployment through Network)](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Hardware Choices](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hardware.html) — doc
- [DataStax Documentation — Capacity Planning and Hardware Selection](https://docs.datastax.com/en/planning/oss/capacity-planning.html) — doc
- [Apache Cassandra Documentation — Data Replication (SimpleStrategy and NetworkTopologyStrategy)](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html) — doc
- [Apache Cassandra 5.0 — Trie Memtables and Trie-Indexed SSTables](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Features-Trie-Memtables-and-Trie-Indexed-SSTables.html) — doc
- [CASSANDRA-13701 — Lower default num_tokens](https://issues.apache.org/jira/browse/CASSANDRA-13701) — doc
