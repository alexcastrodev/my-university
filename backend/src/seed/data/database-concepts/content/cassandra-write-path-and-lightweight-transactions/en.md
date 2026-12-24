---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Cassandra writes quickly because it never searches for the old value: it only adds the new one at the end. The price appears in two places: to delete is also to write, and to check before writing is expensive. This lesson shows the path of a write, and the operation `IF NOT EXISTS`.

## Use Cases

- Understand why writing is faster than reading.
- Guarantee a unique e-mail.
- Know when `BATCH` helps, and when it gets in the way.

## Deep Dive

I ran everything with Cassandra 5.0.

### The path, within a node

```mermaid
flowchart LR
    W["Write"] --> L["Commit log<br/>on disk"]
    L --> M["Memtable<br/>in memory"]
    M --> R["ok"]
    M -.->|"later, when full"| S["SSTable<br/>on disk, in order"]
```

1. It is written at the end of a file, the *commit log*. If the machine falls, it is recovered from it.
2. It enters a table in memory, the *memtable*.
3. "ok".

Later, the memory is written to the disk, already in order, in a file that **never changes**: the *SSTable*. As there is no search nor correction, the cost of a write does not increase with the size of the table.

One detail: by default, the commit log goes to the disk every 10 seconds, and not at each write. If the machine loses power, that node loses the last ones. The other copies save you, and it is one more reason for `QUORUM`.

### To delete is to write

A `DELETE` saves a mark, the *tombstone*: "this was deleted". The data only leaves the disk later. I saved and deleted 3,000 rows in the same partition, and asked for one:

```text
Read 0 live rows and 3000 tombstone cells
```

To return nothing, it read 3,000 marks. Above 1,000 it warns; above 100,000, the reading gives an **error**. This is why a queue in Cassandra goes wrong.

### Only if it does not exist

```sql
INSERT INTO app.users (email, name) VALUES ('ana@example.com', 'Ana') IF NOT EXISTS;

UPDATE app.users SET name = 'Ana Silva' WHERE email = 'ana@example.com' IF name = 'Ana';
```

| I did | `[applied]` |
|---|---|
| Create `ana@example.com` | `True` |
| Create it again, with another name | `False`, with the current data |
| Six at the same time, with the same key | one `True`, five `False` |

It is called a *lightweight transaction*, but it is not light: the nodes need to agree first, with several trips between them. In my group, a common write took 0.5 ms, and these, competing for the same key, 51 ms.

- Always look at `[applied]`: a refusal **is not an error**.
- It is valid within one partition only.
- Do not mix, in the same row, writes with and without `IF`: the common one can pass over the other.
- It also needs the majority alive.

### `BATCH`

It guarantees that all of the writes will happen, even if one node falls. It serves to keep two tables equal. It is not a transaction: another person can see half. And it is not for speed: for that, send separate writes in parallel.

## Trade-offs

- **A counter (`counter`) cannot be repeated with safety:** if it gives a timeout, you do not know if it added.
- **A lot of `IF`?** If most of the writes need to check before, PostgreSQL does this better.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 9, "Writing and Reading Data" (Writing), p. 285-304](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Dynamo: Writes](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#writes) — doc
- [Apache Cassandra Documentation — Lightweight Transactions](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#lightweight-transactions) — doc
- [Apache Cassandra Documentation — Storage Engine (commit log, memtables, SSTables)](https://cassandra.apache.org/doc/latest/cassandra/architecture/storage-engine.html) — doc
- [Apache Cassandra Documentation — cassandra.yaml File Configuration](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) — doc
- [Apache Cassandra Documentation — Liberating cassandra.yaml Parameters' Names from Their Units](https://cassandra.apache.org/doc/4.1/cassandra/configuration/configuration.html) — doc
- [Apache Cassandra Blog — Apache Cassandra 4.1: New SSTable Identifiers](https://cassandra.apache.org/_/blog/Apache-Cassandra-4.1-New-SSTable-Identifiers.html) — doc
- [Apache Cassandra Wiki — CEP-14: Paxos Improvements](https://cwiki.apache.org/confluence/display/CASSANDRA/CEP-14:+Paxos+Improvements) — doc
- [CQL Reference — BATCH](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html#batch) — doc
