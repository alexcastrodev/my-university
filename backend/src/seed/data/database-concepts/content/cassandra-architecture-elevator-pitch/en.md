---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Cassandra is a database made to write a lot, all the time, without stopping when a server falls. In my test, with one of three nodes down, it continued writing and reading. In exchange, it only searches by the key. This lesson says what it is, for whom, and when it is an exaggeration.

## Use Cases

- Decide if your project needs Cassandra.
- Explain it to a team in a few minutes.
- Compare it with PostgreSQL and DynamoDB.

## Deep Dive

I ran the examples with Cassandra 5.0.

### What it is

- **All the nodes are equal.** There is no main one: any of them receives writes.
- **The data is divided** by the partition key, and each piece has copies in several nodes (usually 3).
- **You choose, in each request,** how many copies need to answer.
- **To grow, add nodes.** Double the nodes, about double the capacity.

### What it does well

I stopped nodes of a group of three, with three copies of each piece of data:

| Nodes down | With majority (`QUORUM`) | With one copy (`ONE`) |
|---|---|---|
| 0 | works | works |
| 1 | **works** | works |
| 2 | error | works, with less guarantee |

There is no wait for the choice of a new leader, because there is no leader. In MongoDB, the same failure made the writes wait for 11 seconds.

### What it does not do

```sql
SELECT * FROM readings WHERE country = 'PT';
```

```text
Cannot execute this query as it might involve data filtering
and thus may have unpredictable performance
```

The search without the key is refused. There are also no `JOIN`s. It seems like SQL, but you need to know the searches first, and create one table for each.

### Good and bad cases

| Good | Bad |
|---|---|
| Measurements, messages, history of events | Reports with free filters |
| Many more writes than one server accepts | Less than some hundreds of GB |
| Users on several continents | Stock and balance, with many transactions |
| Data that expires by itself (TTL) | Queues: deleting a lot makes it slow |

### Compare

| | Cassandra | DynamoDB | PostgreSQL |
|---|---|---|---|
| Who takes care of it | you | AWS | you, or a service |
| Where it runs | anywhere | AWS | anywhere |
| New searches | a new table | a new index | a new line |
| Writing in several regions | yes, native | yes, global tables | difficult |

### The real cost

Production begins with three nodes, with 32 GB of memory each, and someone who knows how to operate them: repairs every week, disks at half to have room for compaction. If your data fits in one PostgreSQL, use PostgreSQL.

## Trade-offs

- **Repeated data is the rule:** the same information in two or three tables, and your application keeps them equal.
- **ScyllaDB** speaks the same language, and may need fewer machines.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 2, "Introducing Cassandra", p. 15-35](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Avinash Lakshman and Prashant Malik, "Cassandra — A Decentralized Structured Storage System" (LADIS 2009)](https://www.cs.cornell.edu/projects/ladis2009/papers/lakshman-ladis2009.pdf) — doc
- [DeCandia et al., "Dynamo: Amazon's Highly Available Key-value Store" (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) — doc
- [Chang et al., "Bigtable: A Distributed Storage System for Structured Data" (OSDI 2006)](https://research.google.com/archive/bigtable-osdi06.pdf) — doc
- [Apache Cassandra Documentation — Architecture Overview](https://cassandra.apache.org/doc/latest/cassandra/architecture/overview.html) — doc
- [IBM Newsroom — IBM to Acquire DataStax, Deepening watsonx Capabilities (February 2025)](https://newsroom.ibm.com/2025-02-25-ibm-to-acquire-datastax,-deepening-watsonx-capabilities-and-addressing-generative-ai-data-needs-for-the-enterprise) — doc
