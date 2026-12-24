---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

To move from a relational database to Cassandra is not to copy the tables: it is to design again. And almost always other tools work next to it, such as Kafka to receive data, and Spark for reports. This lesson shows the order of a migration without stopping, and what each integration requires.

## Use Cases

- Plan the exit from a database that no longer supports the writes.
- Send events from Kafka to Cassandra.
- Do a report over data in Cassandra.

## Deep Dive

The commands of loading I tested with Cassandra 5.0. The integrations follow the documentation of each project.

### Before: is it necessary?

A migration costs months. Exhaust first the indexes, a larger machine, partitions and reading copies. Leave when the limit is of **writing**, or of being in several regions.

### 1. Design again

List the searches, and make one table for each. Three tables with `JOIN` can become five, with repeated data. What was a report with free filters **does not go**: it stays in the relational, or goes to an analysis tool.

### 2. Move without stopping

```mermaid
flowchart LR
    A["Application"] -->|"1. writes in both"| O["Old database"]
    A -->|"1. writes in both"| N["Cassandra"]
    O -->|"2. copies the past"| N
    N -->|"3. compare, then read here"| A
```

1. **Write in both.** The old one continues to be the correct one. An error in the new one goes to a log, and does not stop the user.
2. **Copy the past.** Use the **original date** in the writes:

```sql
INSERT INTO app.users (email, name)
VALUES ('ana@example.com', 'Ana') USING TIMESTAMP 1766534400000000;
```

This is the detail that saves the migration. Without it, the old copy arrives later, has the most recent date, and **passes over** the change that the user has just made. With it, the most recent wins, in any order.

3. **Compare.** Read from both, answer with the old one, and record the differences, for weeks.
4. **Exchange the reading**, and afterwards turn off the old one.

To load a file:

| Amount | Tool |
|---|---|
| Up to one or two million rows | `COPY ... FROM` in `cqlsh` |
| More | DSBulk, or a Spark job |

`COPY` loaded my 50,000 rows in 1.1 seconds.

### Kafka

| Direction | How |
|---|---|
| Kafka to Cassandra | a *sink connector* of Kafka Connect |
| Cassandra to Kafka | CDC, with Debezium |

The first is simple, and fits well: if a message arrives twice, saving the same row again changes nothing. But do not use it with counters.

The second is more difficult: each change appears once **per copy**, and needs to be filtered. If you can, make the application send to Kafka first, and let Cassandra be one of the readers.

### Spark

Cassandra does not add up nor group well. Spark reads all the nodes in parallel and does the calculation. Create a **second data center** only for this, with its own copies: the report does not compete with the users.

For a small team, exporting once a day to Parquet files, and using DuckDB or a cloud service, is much simpler.

## Trade-offs

- **Writing in both can fail in one.** The comparison is not optional.
- **Keep the way back** until the end: continue writing in the old one for some weeks after the exchange.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 15, "Migrating and Integrating"](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [DataStax Kafka Sink Connector — GitHub repository (datastax/kafka-sink)](https://github.com/datastax/kafka-sink) — doc
- [DataStax Apache Kafka Connector — Confluent Hub listing](https://www.confluent.io/hub/datastax/kafka-connect-cassandra-sink) — doc
- [Apache Cassandra Spark Connector — GitHub repository (apache/cassandra-spark-connector)](https://github.com/apache/cassandra-spark-connector) — doc
- [Debezium Connector for Cassandra — documentation](https://debezium.io/documentation/reference/stable/connectors/cassandra.html) — doc
- [Apache Cassandra Documentation — Change Data Capture (CDC)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/cdc.html) — doc
- [Apache Kafka Documentation — Kafka Connect](https://kafka.apache.org/documentation/#connect) — doc
