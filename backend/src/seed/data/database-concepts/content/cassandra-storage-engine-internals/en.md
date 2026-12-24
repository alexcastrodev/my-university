---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Cassandra never changes a file: each group of writes becomes a new one. The same row can be in several, and a deleted one continues on the disk. The *compaction* puts it in order. In my test, it reduced three files to one, and the space to a third. This lesson shows the files, and how to choose the strategy.

## Use Cases

- Understand why the disk grew after deleting.
- Choose the compaction of a table.
- Know how much free disk to leave.

## Deep Dive

I ran everything with Cassandra 5.0.

### From memory to disk

```mermaid
flowchart LR
    M["Memtable<br/>in memory"] --> F1["File 1"]
    M --> F2["File 2"]
    M --> F3["File 3"]
    F1 --> C["Compaction"]
    F2 --> C
    F3 --> C
    C --> N["One new file"]
```

Each file on the disk, the *SSTable*, is ordered and never changes. It comes with others next to it:

| File | Serves for |
|---|---|
| `Data.db` | the rows, compressed |
| `Index.db` | where each partition begins |
| `Filter.db` | says "this partition is certainly not here" |
| `SAI...` | the indexes that you created |

The filter (*Bloom filter*) avoids opening files for nothing: for 100 partitions, it occupied 416 bytes. It can be wrong by saying "maybe", and never by saying "no".

Compression is on by default. My table occupied 15% of the original size, because the texts were repeated.

### Compaction

I wrote the same 20,000 rows three times:

| | Files | Disk |
|---|---|---|
| Before | 3 | 1.35 MB |
| After | 1 | 0.44 MB |

It joins the files, keeps only the most recent value of each column, and deletes the old ones. While it works, it needs space for the two: **leave about half of the disk free** with the classic strategy.

### Deleting

A `DELETE` adds a mark. I deleted half of the 20,000 rows:

| | Disk |
|---|---|
| Before deleting | 0.44 MB |
| Right after | **0.68 MB** |
| After the compaction | 0.24 MB |

The disk **grew** when deleting. And the mark only leaves after `gc_grace_seconds` (10 days): I reduced it to zero only for the test. In production, this can bring back deleted data. See `cassandra-read-path-and-repair`.

### Which strategy?

| Strategy | For |
|---|---|
| `UnifiedCompactionStrategy` | the new one, from version 5.0. It adapts to reading or to writing. Good for new tables |
| `SizeTieredCompactionStrategy` | the default of the common configuration. Many writes |
| `LeveledCompactionStrategy` | many readings and updates. Uses more disk to write |
| `TimeWindowCompactionStrategy` | measurements by time, with TTL |

```sql
ALTER TABLE app.readings
  WITH compaction = {'class': 'UnifiedCompactionStrategy'};
```

The last one keeps each period in its file, and deletes **the entire file** when everything in it has expired. For this, all of the data needs a TTL, and you should not write in old periods.

### See the state

```bash
nodetool tablestats app.readings
nodetool compactionstats
```

If the pending compactions only grow, the disk cannot keep up with the writes.

## Trade-offs

- **Do not run `nodetool compact` by habit:** it creates a huge file, that takes a long time to be joined again.
- **It is a known design:** RocksDB, HBase and ScyllaDB work the same way (*LSM-tree*).

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 6, "The Cassandra Architecture" ("Memtables, SSTables, and Commit Logs" through "Storage Engine")](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Apache Cassandra Documentation — Storage Engine (commit log, memtables, SSTables)](https://cassandra.apache.org/doc/latest/cassandra/architecture/storage-engine.html) — doc
- [Apache Cassandra Documentation — Compaction](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/index.html) — doc
- [Apache Cassandra Blog — Apache Cassandra 5.0 Features: Unified Compaction Strategy](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Features-Unified-Compaction-Strategy.html) — doc
- [Apache Cassandra Documentation — Bloom Filters](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/bloom_filters.html) — doc
- [Apache Cassandra Documentation — Compaction: Tombstones and gc_grace_seconds](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/tombstones.html) — doc
