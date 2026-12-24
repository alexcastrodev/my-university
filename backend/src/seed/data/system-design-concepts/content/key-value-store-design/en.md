---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Distributed Key-Value Store"
description: "A key-value store in 50 lines survived a crash in the middle of a write. Why the log comes before everything, what each confirmation on the disk costs, and how to go from one machine to several."
difficulty: Intermediate
readingTime: 5
tags:
  - Distributed Systems
  - NoSQL
  - Sharding
  - Fault Tolerance
  - Data Modeling
prerequisites:
  - Consistent Hashing
  - CAP Theorem
  - Basic client-server networking
related:
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: CAP Theorem
    slug: cap-theorem
  - label: "Read/Write Splitting and CQRS-Lite"
    slug: read-write-splitting-and-cqrs-lite
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - Polyglot Persistence
  - Consensus and Coordination Services
---

## Overview

I wrote a key-value database with about 50 lines. Then I simulated a crash in the middle of a write, leaving half of a record in the file. On opening, it noticed, threw away the half and continued with the 100 keys, all correct.

The idea is that of **Bitcask**, used in Riak: one file that only grows and a table in memory. This lesson shows how it works, and what changes when there are several machines.

The tests are in Node.js 24.

## On One Machine

```mermaid
flowchart LR
    S["set k1 = 5"] --> F["End of the file: size, checksum, data"]
    S --> I["Memory: k1 is at position 120"]
    G["get k1"] --> I
    I --> F
```

- **Write**: add to the end of the file and note the position in memory.
- **Read**: look at the position in memory and read once from the disk.
- **Change a key**: write again at the end. The old one becomes waste.

```javascript
set(key, value) {
  const data = Buffer.from(JSON.stringify([key, value]));
  const head = Buffer.alloc(8);
  head.writeUInt32BE(crc32(data), 0);
  head.writeUInt32BE(data.length, 4);
  writeSync(this.file, Buffer.concat([head, data]));
  fsyncSync(this.file);
  this.index.set(key, { at: this.end + 8, size: data.length });
  this.end += 8 + data.length;
}
```

`fsyncSync` asks the system to take the data to the disk. Without it, "saved" means "it is in the memory of the operating system", and a power failure deletes it.

| 2,000 writes | Time |
|---|---|
| `fsync` on each one | 1,570 ms |
| `fsync` on every 100 | 18.5 ms |
| Without `fsync` | 1.4 ms |

This is why databases join the confirmations of several clients into a single trip to the disk (*group commit*). Everybody waits a little, and nobody loses.

## After a Crash

On opening, the program reads the file from the beginning and rebuilds the table in memory. If the **checksum** of a record does not match, or the record is incomplete, it cuts the file there.

As each record has its size and its checksum, a write cut in half is never confused with valid data.

## The Waste

In my test, I wrote 2,000 times in 100 keys. The file had 50,708 bytes, and only **2,608** were of current data. From time to time, copy the current ones to a new file and exchange. It is **compaction**.

The limit of this design: all the keys need to fit in memory, and there is no search by range. An [LSM tree](oltp-storage-btrees-vs-lsm-trees) solves the two.

## On Several Machines

When one machine is not enough, there are four questions. Each one has its own lesson:

| Question | Common answer |
|---|---|
| In which machine is the key? | [Consistent hashing](consistent-hashing) |
| How many copies? | 3, in different places |
| How many need to confirm? | 2 of 3: see [Leaderless Replication](multi-leader-and-leaderless-replication) |
| What if two people change it together? | [Version vectors](logical-clocks-and-ordered-ids), or one leader per key |

The two answers of the last line are very different products. With a leader, the client sees a simple database, which can stop for some seconds in a failure. Without a leader, it never stops, and the application deals with two versions.

## In Real Life

Do not write yours for production. Use **Redis** or Valkey for data in memory, **RocksDB** inside your program, **DynamoDB** or **Cassandra** for many machines, and **etcd** for configuration.

Writing a small one is an excellent study: it shows what a database promises when it says "saved".

## Trade-offs

- **`fsync` always**: nothing confirmed is lost, and each write waits for the disk.
- **`fsync` from time to time**: fast, and the last moments can be lost.
- **Table in memory**: one read from the disk per key, and the memory limits the quantity of keys.

## Interview Questions

- What does "saved" mean without `fsync`?
- How does the database notice a write cut in half?
- Why does the file grow even with the same 100 keys?
- What changes when choosing a design with a leader or without one?

## References

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 6, "Design A Key-value Store"](https://bytebytego.com)
- [DeCandia et al., "Dynamo: Amazon's Highly Available Key-value Store" (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/)
- [Wikipedia — Merkle tree](https://en.wikipedia.org/wiki/Merkle_tree)
