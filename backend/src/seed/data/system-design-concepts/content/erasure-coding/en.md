---
version: 1.0
updatedAt: 2026-12-23
title: "Erasure Coding: Durability Without Three Copies"
description: "Three copies occupy 3 times the space and survive the loss of 2. A 6+3 code occupies 1.5 and survives the loss of 3. How it works, with an XOR first, and the price that shows up at the time of repair."
difficulty: Advanced
readingTime: 11
tags:
  - Storage
  - Durability
  - Replication
  - Cost
prerequisites: []
related:
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Single-Leader Replication"
    slug: single-leader-replication
  - label: "Merkle Trees: Hash Trees for Efficient Verification and Anti-Entropy"
    slug: merkle-trees
---

## Overview

Disks die every day in a large system. The simplest protection is to keep three copies of everything, on different machines. It works, and it costs: for 1 PB of photos, you buy 3 PB.

**Erasure coding** gives similar protection, or better, with about half of the disk. The object is divided into pieces, some extra ones are calculated, and **any** sufficiently large group of pieces rebuilds the original. This is how object storage services, HDFS and Ceph keep large files.

The saving has a price, which does not appear when writing. It appears when a disk dies.

## The Idea, With an XOR

You have two numbers, 10 and 6, on two disks. On a third, keep the XOR of them: `10 ^ 6 = 12`.

If the disk with the 10 dies: `12 ^ 6 = 10`. If the one with the 6 dies: `12 ^ 10 = 6`. With **1.5 times** the space, you survive the loss of any one of the three. Two copies would occupy 2 times for the same protection. This is RAID 5.

To survive the loss of two or more, the XOR is not enough. The **Reed-Solomon** code, from 1960, does the same with more extra pieces: each one is a different combination of the data. Losing some is like having a system of equations with enough equations left to solve it.

```mermaid
flowchart LR
    O["Object"] --> D1["1"] & D2["2"] & D3["3"] & D4["4"]
    D1 & D2 & D3 & D4 --> P1["Parity 1"] & P2["Parity 2"]
    D1 -.- A[("Machine A")]
    D2 -.- B[("Machine B")]
    D3 -.- C[("Machine C")]
    D4 -.- E[("Machine D")]
    P1 -.- F[("Machine E")]
    P2 -.- G[("Machine F")]
```

The notation is `RS(k, m)`: k pieces of data and m of parity. Any k of the k + m are enough.

## The Numbers

I wrote a small one in Java, and for each configuration I tried to rebuild from **all** possible combinations of surviving pieces. The last column is the chance of losing the object if each disk has a 1% chance of being dead at the same moment:

| Scheme | Space | Survives losing | Combinations recovered | Chance of loss |
|---|---|---|---|---|
| 2 copies | 2.0x | 1 | | 1 in 10,000 |
| **3 copies** | **3.0x** | 2 | | 1 in 1 million |
| RS(4, 2) | 1.5x | 2 | 15 of 15 | 1 in 51,000 |
| **RS(6, 3)** | **1.5x** | 3 | 84 of 84 | 1 in 830,000 |
| RS(10, 4) | 1.4x | 4 | 1,001 of 1,001 | 1 in 5.4 million |

Look at RS(4, 2). It survives losing 2, like the three copies, and even so the chance of loss is 20 times greater. There are 6 disks that can fail instead of 3. "How many can I lose" is not the whole story.

This account assumes that disks fail independently. In reality, an entire rack loses power, or a batch of disks from the same factory ages together. That is why **where** each piece goes matters as much as the code: 9 pieces, on 9 machines, in at least 3 different racks or zones.

## The Price: Repairing

A machine with a piece dies. To rebuild it:

| Scheme | Reads from the network | To rebuild |
|---|---|---|
| 3 copies | 64 MB | 64 MB |
| RS(6, 3) | **64 MB** | 11 MB |
| RS(10, 4) | **64 MB** | 6 MB |

To rebuild one piece of RS(10, 4), it is necessary to read 10. For each byte lost, 10 cross the network. When a disk of 20 TB dies, this is 200 TB of reading spread over the cluster, competing with the users.

And it is not only when a disk dies. Machines restart for updates all the time. If someone asks for an object with a piece temporarily absent, the system needs to do the calculation at that moment, to answer: it is the **degraded read**, slower.

Microsoft attacked this in Azure with **local reconstruction codes**: besides the global parities, it keeps some that cover only part of the pieces. The most common failure, of only one, is solved by reading a small group. It uses a little more disk, and much less network.

## When Not to Use It

- **Small objects.** Dividing 4 KB into 6 pieces creates 9 operations and 9 records of metadata for almost nothing. Systems join many small objects into a large block, and encode the block.
- **Data that changes.** Changing one byte requires recalculating all the parities. It is for data written once: photos, videos, backups, old logs.
- **Data read all the time.** With three copies, there are three places to read from. With pieces, each read needs 6 machines, and waits for the slowest.

So the usual thing is to combine: **new data in three copies, and old data in erasure coding**. Facebook did this with photos: those from the last weeks are accessed a lot, and the old ones, almost never. The f4 system took the old ones from an effective 3.6 copies to 2.8, and then to 2.1, already counting the protection against losing an entire data center.

The CPU is not usually the problem. My version, without any optimization, encoded 64 MB in about 100 ms with RS(6, 3). Libraries that use the vector instructions of the processor are dozens of times faster.

## It Is Not a Backup

Erasure coding and copies protect against **disks** that die. If the application deletes the object, or writes garbage over it, the garbage is encoded with great care, with 9 pieces. Against this, there are versions, protection against deletion, and a backup somewhere else.

And a disk can return wrong data without giving an error. The code knows how to rebuild a piece that is **missing**, but it needs to know which one it is. So each piece has a checksum, and a process that reads everything from time to time and compares. See `merkle-trees`.

## Trade-offs

- **You probably will not implement it.** You will choose it: a storage class in the cloud, a policy in HDFS, a pool in Ceph or MinIO. This lesson is for choosing with your eyes open.
- **A larger k saves disk and worsens the repair.** Going from RS(6, 3) to RS(10, 4) saves 7% of space, and each repair reads the same 64 MB to rebuild almost half.
- **It requires many machines.** RS(6, 3) needs at least 9, plus one to rebuild on. With 4 servers, use copies.
- **Databases rarely use it.** They change data all the time and need fast reading. Replication continues to be the right choice there.
- **The slowness of repair is part of durability.** The more it takes, the greater the chance of another failure in the meantime. Measure how long your cluster takes to recover a disk.

## Interview Questions

- How can RS(6, 3) survive more losses than three copies, using half of the space?
- Why does RS(4, 2), which also survives 2 losses, have a greater chance of losing data than 3 copies?
- What happens on the network when a 20 TB disk dies, with copies and with erasure coding?
- Which data would you keep in copies, and which in erasure coding?
- Why does erasure coding not replace the backup?

## References

- [Huang et al., "Erasure Coding in Windows Azure Storage" (USENIX ATC 2012)](https://www.usenix.org/conference/atc12/technical-sessions/presentation/huang)
- [Muralidhar et al., "f4: Facebook's Warm BLOB Storage System" (OSDI 2014)](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/muralidhar)
- [Apache Hadoop: HDFS Erasure Coding](https://hadoop.apache.org/docs/stable/hadoop-project-dist/hadoop-hdfs/HDFSErasureCoding.html)
- [Backblaze: Reed-Solomon coding explained, with Java code](https://www.backblaze.com/blog/reed-solomon/)
