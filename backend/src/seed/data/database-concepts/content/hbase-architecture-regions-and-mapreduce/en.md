---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

I divided an HBase table into four pieces, to have four times more capacity, and wrote 100,000 rows with the date at the beginning of the key. **All of them fell into the same piece.** The others received zero. This lesson shows how HBase divides the data, and why the key decides everything.

## Use Cases

- Design the key of a table that receives a lot of data.
- Understand the parts of an HBase group.
- Process an entire table with Spark or MapReduce.

## Deep Dive

I ran the examples with HBase 2.5, on one machine.

### The pieces

```mermaid
flowchart LR
    C["Application"] -->|"1. where is the key?"| M["hbase:meta table"]
    C -->|"2. reads and writes<br/>directly"| R1["Server 1<br/>keys up to 3"]
    C --> R2["Server 2<br/>keys from 3 on"]
    H["Master"] -.->|"distributes the pieces"| R1
    H -.-> R2
    R1 --> D["HDFS or S3"]
    R2 --> D
```

- **Region:** a range of keys, in order. It is the unit that is divided and moved.
- **RegionServer:** serves several regions. Each region belongs to **one** server only.
- **Master:** distributes the regions. It is not in the path of the readings.
- **ZooKeeper:** says who is alive.
- **HDFS or S3:** keeps the files, and makes the copies.

As each key has a single owner, the reading always sees the last write. The price: if a server falls, its regions stay unavailable until the Master gives them to another, which can take from seconds to some minutes. In Cassandra, any copy would answer. See `cassandra-beyond-relational-cap-theorem-tradeoffs`.

### The key that goes wrong

```mermaid
flowchart LR
    A["Key begins with the date"] --> A1["100,000 writes<br/>in one piece"]
    A --> A2["0 in the others"]
    B["Key begins with 0 to 9"] --> B1["30,000"]
    B --> B2["30,000"]
    B --> B3["30,000"]
    B --> B4["10,000"]
```

```ruby
create 'events', 'd', SPLITS => ['3', '6', '9']
```

Four regions. With the key `2026-12-24-0000001`, the new rows are always neighbors, and a single server works. By placing one digit in front (`7-2026-12-24-0000007`), they were spread.

This digit is called *salt*. The price is in the reading: to search one day, you do ten searches, one per digit, and join them.

| Key | Spreads? | Reads a range? |
|---|---|---|
| Date first | no | easily |
| Salt + date | yes | in 10 searches |
| Sensor + date | yes, with many sensors | easily, within a sensor |

The last one is the best when it fits: begin with **who**, and end with **when**.

### Division

When a region grows (10 GB by default), it is divided by itself. You can also ask for it: `split 'events', '2026-12-24-0050000'` created the second one in seconds, without copying the data.

A new table has **one** region: everything goes to one server until the first division. Therefore, before a large load, create it already divided, with `SPLITS`.

### Process the entire table

A program reads each region in parallel, near the data. It is what MapReduce did, and what Spark does today, with the `hbase-connectors` project. In a report, prefer to read a *snapshot*: it does not compete with the users.

## Trade-offs

- **It is a lot to operate:** HBase, ZooKeeper and HDFS. It makes sense for those who already have Hadoop, or as a service: Bigtable has the same model.
- **Many companies left it.** For a new project, compare first with Cassandra, DynamoDB and Bigtable.

## Documentation Links

- [Luc Perkins, Eric Redmond, and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018) — Chapter 3, "HBase", Day 2: "Working with Big Data", p. 67-82](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) — doc
- [Apache HBase Reference Guide — Architecture (Regions, RegionServers, Master, ZooKeeper)](https://hbase.apache.org/book.html#architecture) — doc
- [Apache HBase Reference Guide — Catalog Tables (hbase:meta)](https://hbase.apache.org/docs/architecture/catalog-tables/) — doc
- [Apache HBase Reference Guide — HBase and MapReduce](https://hbase.apache.org/docs/mapreduce/) — doc
- [Apache HBase Reference Guide — HBase and Spark](https://hbase.apache.org/docs/spark/) — doc
- [Apache HBase-Connectors project (apache/hbase-connectors)](https://github.com/apache/hbase-connectors) — doc
- [Apache HBase Releases](https://github.com/apache/hbase/releases) — doc
