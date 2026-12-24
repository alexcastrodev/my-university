---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In each request to Cassandra, you say how many copies need to answer. One is faster; the majority guarantees that you read what you wrote. This lesson gives the rule for choosing, with what happened when I stopped the nodes one by one.

## Use Cases

- Choose the level of each operation.
- Understand the error `Cannot achieve consistency level`.
- Configure an application with two data centers.

## Deep Dive

I ran everything with Cassandra 5.0, three nodes and three copies of each piece of data (RF = 3).

### The test

| Nodes down | `ONE` | `QUORUM` (2 of 3) | `ALL` |
|---|---|---|---|
| 0 | works | works | works |
| 1 | works | **works** | error |
| 2 | works | error | error |

The write always goes to **all** the copies. The level only says how many need to confirm for you to receive the "ok". Follow a write with one node down:

```viz
type: graph
node CLIENT Client 0 3
node COORD Coord 2 3
node R1 R1 4 1
node R2 R2 4 3
node R3 R3 4 5
node HINT Hint 2 6
edge CLIENT COORD
edge COORD R1
edge COORD R2
edge COORD R3
edge COORD HINT directed
---
visit CLIENT | One INSERT at CL=QUORUM. The keyspace has RF=3, so Q = floor(3/2 + 1) = 2 replicas must acknowledge. The client connects to whatever node it likes and knows nothing about which nodes own this partition.
traverse CLIENT COORD | Whichever node the client connected to becomes the coordinator for this query. It is a per-query role, not a fixed one -- the next query may be coordinated by a different node entirely.
visit COORD | The coordinator hashes the partition key to a token and asks the keyspace's replication strategy who owns that token range. NetworkTopologyStrategy answers R1, R2, R3 -- three replicas placed on three different racks.
traverse COORD R1 | For a write the coordinator contacts ALL replicas, not just the two that quorum needs. The consistency level decides how many must answer; it never decides how many get asked.
traverse COORD R2 | R2 receives the same mutation.
traverse COORD R3 | So does R3 -- except R3 is down, its rack switch having failed a minute ago. The coordinator does not know that yet; it finds out by not hearing back.
visit R1 | R1 applies the mutation and acknowledges. That is 1 of the 2 acks quorum requires. At CL=ONE the coordinator would already be returning success to the client right here, on this single ack.
visit R2 | R2 acknowledges. 2 of 2 -- quorum satisfied, and the write is reported successful to the client. R1 and R2 now form a set that must overlap with any later QUORUM read of this partition.
mark R3 | R3 never answers. At CL=ALL this identical write would have FAILED on that one silent replica, even though two thirds of the replica set took it without complaint. That is the availability price of the strongest level.
traverse COORD HINT | Because a replica that owns this data missed the write, the coordinator writes a hint: a small note recording the mutation plus the fact that it belongs to R3.
visit HINT | The hint is not a node in the ring -- it lives in the coordinator's own hints store. It does not count toward the consistency level (only CL=ANY treats a bare hint as a successful write) and it is discarded once max_hint_window passes, three hours by default.
visit CLIENT | Success returns to the client. The row is on 2 of 3 replicas. R3 converges later: by hint replay once gossip reports it back up, by read repair on the next quorum read that touches this partition, or by an operator-run repair.
```

### The rule

If the copies written plus the copies read exceed the total, at least one that you read has the last write:

`W + R > RF`

| Write | Read | Sum, with RF 3 | Always sees the last? |
|---|---|---|---|
| `QUORUM` | `QUORUM` | 4 | yes |
| `ALL` | `ONE` | 4 | yes, but one node down stops the writes |
| `ONE` | `ONE` | 2 | **no** |

I tested the last one: a node came back without a write, and reading through it with `ONE` found the data in only **1 of 8** attempts.

### Which to use

- **`LOCAL_QUORUM` to write and to read:** the default for almost everything. It is the majority, only in your data center.
- **`LOCAL_ONE`:** for measurements and counts in which an old value does no harm.
- **Avoid `ALL`:** any failure stops everything.

With two data centers, `QUORUM` waits for an answer from the other side of the ocean. `LOCAL_QUORUM` does not wait: the other receives it soon after.

```sql
CONSISTENCY LOCAL_QUORUM;
```

This is in `cqlsh`. In the application, it is a configuration of the driver: be careful, because the default is `LOCAL_ONE`.

### An error does not mean "it was not saved"

There are two different errors:

| Error | What happened |
|---|---|
| `Unavailable` | there were not enough nodes, and it did not even try |
| `WriteTimeout` | tried, and did not receive enough confirmations: **it may have been saved** |

There is no undo. Do a write that can be repeated: the same identifier, the same value.

### How many copies

RF 3 is the normal one. With RF 2, the majority is 2: any node down stops everything. It is worse than 3, and spends more than 1.

## Trade-offs

- **`QUORUM` is not a transaction.** Two people that read 10 and save 11 lose one. For this, see `cassandra-write-path-and-lightweight-transactions`.
- **The level is per request.** Decide by the operation, not for the whole application.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 6, "The Cassandra Architecture" (Replication Strategies through Anti-Entropy/Repair), p. 174-185](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Consistency (tunable consistency and consistency levels)](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#tunable-consistency) — doc
- [Apache Cassandra Documentation — Data Replication (SimpleStrategy vs NetworkTopologyStrategy)](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#replication-strategy) — doc
- [Apache Cassandra Documentation — CQL Data Definition (CREATE KEYSPACE replication options)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/ddl.html) — doc
- [Apache Cassandra Documentation — cassandra.yaml Configuration Reference (max_hint_window, guardrails, ideal_consistency_level)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) — doc
- [Apache Cassandra Documentation — Hints](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hints.html) — doc
- [Apache Cassandra Documentation — Repair](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html) — doc
- [Apache Cassandra Documentation — Transient Replication (experimental)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/transientreplication.html) — doc
