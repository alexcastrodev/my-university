---
version: 1.1
updatedAt: 2026-12-24
title: "Merkle Trees: Hash Trees for Efficient Verification and Anti-Entropy"
description: "Two copies of 1 million items differ in one. Finding it took 41 comparisons, about 1 KB. How the tree of hashes works, how to prove that an item belongs to it, and the forged proof that a careless version accepts."
difficulty: Intermediate
readingTime: 5
tags:
  - Data Integrity
  - Cryptography
  - Distributed Systems
  - Replication
  - Blockchain
  - Zero-Knowledge Proofs
  - Post-Quantum Cryptography
prerequisites:
  - Cryptographic hash functions (SHA-256 or similar, at a conceptual level)
  - Basic binary tree traversal
  - Big-O notation
related:
  - label: "Designing a Distributed Key-Value Store"
    slug: key-value-store-design
  - label: "Multi-Leader and Leaderless Replication"
    slug: multi-leader-and-leaderless-replication
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: "Cassandra Maintenance: Repair, Node Operations, and Backup"
    slug: cassandra-maintenance-repair-node-operations-backup
    feature: database
  - label: "Cassandra Consistency Levels: Tunable Consistency, Quorums, and Coordinator Nodes"
    slug: cassandra-consistency-levels
    feature: database
  - Git internals and content-addressed storage
  - Blockchain transaction integrity
---

## Overview

Two servers have 1 million items each, and **one** is different. Sending the list of all the hashes to compare would take 32 MB. With a Merkle tree, I found the item with **41 comparisons**, about 1.3 KB.

It is a tree of hashes. Git, blockchains, HTTPS certificates and the repair of Cassandra use the idea.

I ran the tests with Node.js 24 and SHA-256.

## How It Is Built

1. Calculate the hash of each item: they are the leaves.
2. Join them two by two, and calculate the hash of each pair.
3. Repeat until there is only one: the **root**.

Any change in an item changes the root. So if two roots are equal, all the data is equal: one comparison of 32 bytes is enough.

## Finding the Difference

If the roots are different, go down only where the hashes do not match:

```viz
type: tree
insert root h(h01+h23) | Both replicas already hold a full tree; the repair session starts by exchanging only the root hash.
insert h01 h(hA+hB) parent=root side=left
insert h23 h(hC+hD) parent=root side=right
insert hA h(A) parent=h01 side=left
insert hB h(B) parent=h01 side=right
insert hC h(C') parent=h23 side=left | Replica B stores a different value under key "C" -- its leaf hash disagrees with Replica A's.
insert hD h(D) parent=h23 side=right
recolor root red | Root hashes disagree between A and B -- something under this tree is out of sync, but not yet which part.
mark h01 | Compare h01 next: both replicas report the same hash.
recolor h23 red | h23 disagrees -- descend only here. The whole A/B subtree under h01 is never even read from disk.
mark hC | Compare hC: mismatch found.
mark hD | Compare hD: matches -- key "D" needs nothing.
recolor hC red | Confirmed: key "C" is the one divergent leaf. Only its value crosses the network.
```

| Different items, in 1 million | Hashes compared | Data |
|---|---|---|
| 1 | 41 | 1.3 KB |
| 10 | 347 | 10.8 KB |
| 1,000 | 20,225 | 632 KB |
| Without the tree | 1,048,576 | 32 MB |

Cassandra uses this to repair copies that lost writes. There, each leaf covers a **range** of rows, and not one. With one row different, the whole range travels. Building the tree also requires reading all the data, so the repair weighs on the server.

## Proving That an Item Is There

You have only the root, and trust it. Somebody hands you an item and says that it is in the tree. They do not need to send the rest: the neighbors of the path are enough.

```mermaid
flowchart TB
    R["root: you already have it"]
    R --- X["recalculate"]
    R --- Y["received: neighbor"]
    X --- A["received: neighbor"]
    X --- B["hash of your item"]
```

Recalculate upwards. If you arrive at the same root, the item is there. For 1 million items, the proof has 20 hashes: **640 bytes**.

This is how a phone checks a blockchain transaction without downloading everything, and how your browser can check that a certificate was published (*Certificate Transparency*).

## The Error That Accepts a Forged Proof

If leaves and nodes use the same calculation, a node in the middle can be presented **as if it were an item**. I made this forgery with the simple version, and it was accepted. The item never existed.

The solution is a different mark for each type:

```javascript
import { createHash } from 'node:crypto';

const hash = (...parts) =>
  createHash('sha256').update(Buffer.concat(parts)).digest();

const leaf = (value) => hash(Buffer.from([0]), Buffer.from(value));
const node = (left, right) => hash(Buffer.from([1]), left, right);
```

With it, the same forgery was refused.

There is a second trap: an odd number of items. Many versions repeat the last one to complete the pair. Then `a, b, c` and `a, b, c, c` have **the same root**. I confirmed it in the test, and Bitcoin already had a failure for this reason (CVE-2012-2459). Move the lone node up without repeating it.

In production, use a ready-made library that follows RFC 9162.

## When Not to Use

- **To know if one file changed**, one hash is enough.
- **If you have the list of changes**, use it: it is cheaper than comparing.
- **If the data changes all the time**, the two trees are never of the same moment.

## Trade-offs

- **Very little network** to compare, and a lot of reading to build.
- **Each change** recalculates only the path to the root: 20 hashes in 1 million.
- **It proves that the data did not change**, and does not say if it was right.

## Interview Questions

- How do you find one different item in 1 million with 41 comparisons?
- What does somebody need to send to prove that an item is in the tree?
- Why should leaves and nodes be calculated in different ways?
- What happens if you repeat the last item when the number is odd?

## References

- [Ralph C. Merkle, "Protocols for Public Key Cryptosystems" (IEEE Symposium on Security and Privacy, 1980) — the original hash-tree construction](https://www.ralphmerkle.com/papers/Protocols.pdf)
- [Laurie, Langley, Kasper, RFC 6962 — "Certificate Transparency"](https://www.rfc-editor.org/rfc/rfc6962)
- [Crosby & Wallach, "Efficient Data Structures for Tamper-Evident Logging" (USENIX Security 2009)](https://www.usenix.org/legacy/event/sec09/tech/full_papers/crosby.pdf)
- [DeCandia et al., "Dynamo: Amazon's Highly Available Key-value Store" (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Satoshi Nakamoto, "Bitcoin: A Peer-to-Peer Electronic Cash System" (2008)](https://bitcoin.org/bitcoin.pdf)
- [Pro Git — "Git Internals: Git Objects"](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects)
- [IPFS Docs — "Merkle DAGs"](https://docs.ipfs.tech/concepts/merkle-dag/)
- [Martin Kleppmann, "Designing Data-Intensive Applications" (O'Reilly, 2017) — Ch. 5, anti-entropy and read repair](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781491903063/)
- [Alex Petrov, "Database Internals" (O'Reilly, 2019) — Merkle trees for replica synchronization](https://www.oreilly.com/library/view/database-internals/9781492040330/)
- [Andreas M. Antonopoulos, "Mastering Bitcoin" (free online edition) — Ch. 9, Merkle trees](https://github.com/bitcoinbook/bitcoinbook)
- [Gavin Wood, "Ethereum: A Secure Decentralised Generalised Transaction Ledger" (Yellow Paper) — Appendix D, the Merkle-Patricia trie](https://ethereum.github.io/yellowpaper/paper.pdf)
- [Ethereum.org Docs — "Merkle Patricia Trie"](https://ethereum.org/en/developers/docs/data-structures-and-encoding/patricia-merkle-trie/)
- [Huelsing, Butin, Gazdag, Rijneveld, Mohaisen, RFC 8391 — "XMSS: eXtended Merkle Signature Scheme"](https://www.rfc-editor.org/rfc/rfc8391)
- [McGrew, Curcio, Fluhrer, RFC 8554 — "Leighton-Micali Hash-Based Signatures" (LMS)](https://www.rfc-editor.org/rfc/rfc8554)
- [Ethereum.org Docs — "ZK-Rollups"](https://ethereum.org/en/developers/docs/scaling/zk-rollups/)
- [Wikipedia — Merkle tree](https://en.wikipedia.org/wiki/Merkle_tree)
