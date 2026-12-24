---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

How does a node know where a piece of data is, without asking a boss? It calculates. And how does it know who is alive? They talk among themselves every second. This lesson shows these two mechanisms, and what they change in the way you assemble the group.

## Use Cases

- Read the output of `nodetool status`.
- Decide in which racks or zones to place the nodes.
- Understand what happens when adding a node.

## Deep Dive

I ran the examples with Cassandra 5.0 and three nodes.

### Who has this data?

```mermaid
flowchart LR
    K["sensor = 's1'"] --> H["Calculates the token,<br/>a number"]
    H --> N["Looks at the map: which<br/>node has this range?"]
    N --> A["Node 1"]
    N --> B["Node 2"]
    N --> C["Node 3"]
```

A function transforms the partition key into a number, the *token*. Each node takes care of ranges of numbers. As all the nodes have the entire map, any of them forwards the request directly to the owners, without going through the others.

```sql
SELECT token(sensor), sensor FROM app.readings LIMIT 3;
```

You also see the owners of a key:

```bash
nodetool getendpoints app readings s1
```

### Several ranges per node

Each node has 16 small ranges, and not one large one (`num_tokens: 16`). When a node enters, it receives a little of each one of the others, and not half of a single one.

In my new group, `nodetool status` showed a division of 76%, 59% and 65%: it is not perfect, and it adds up to more than 100% because there is more than one copy. With three copies in three nodes, each has 100% of the data.

### Who is alive?

Every second, each node talks with up to three others, and exchanges what it knows. It is the *gossip*: the news spreads like a rumor, without a center.

If a node stops answering, the others mark it as down (`DN`). In my test, it took less than 25 seconds:

```text
DN  172.27.0.4  ...  r3
UN  172.27.0.3  ...  r2
UN  172.27.0.2  ...  r1
```

`U` or `D` is alive or down. `N` is normal, `J` entering, `L` leaving.

### Seeds

A new node needs to know someone to enter the conversation: they are the *seeds*, two or three addresses in the configuration. They are not bosses, and if they fall, the group continues. Only the entry of new nodes stops.

### Racks and data centers

You tell each node where it is, in `cassandra-rackdc.properties`:

```text
dc=dc1
rack=r1
```

With this, Cassandra places each copy in a different rack. In the cloud, use the availability zone as the rack: three zones, three copies, and an entire zone can fall.

For this, always use `NetworkTopologyStrategy`. `SimpleStrategy` ignores the racks.

## Trade-offs

- **`num_tokens` is not changed afterwards** in a node with data. Leave it at 16.
- **Add one node at a time.** Afterwards, run `nodetool cleanup` in the old ones: they keep the copies that no longer belong to them until then.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 6, "The Cassandra Architecture" (Data Centers and Racks through Partitioners)](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Dynamo: Gossip, Failure Detection, Snitches, Token Ring, and Virtual Nodes](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html) — doc
- [Apache Cassandra Documentation — Snitch](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/snitch.html) — doc
- [Apache Cassandra Documentation — cassandra.yaml Configuration Reference (num_tokens, endpoint_snitch, partitioner)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) — doc
- [Apache Cassandra Documentation — Adding, Replacing, Moving and Removing Nodes](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/topo_changes.html) — doc
- [CASSANDRA-13701 — Lower default num_tokens](https://issues.apache.org/jira/browse/CASSANDRA-13701) — doc
