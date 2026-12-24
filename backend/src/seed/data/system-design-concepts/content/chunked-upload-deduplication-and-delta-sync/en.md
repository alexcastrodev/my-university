---
version: 1.1
updatedAt: 2026-12-24
title: "Chunked Upload, Deduplication, and Delta Sync"
description: "One byte at the beginning of a 100 MB file forced 100 MB to be sent again. Cutting by the content, 0.9 MB. How to divide files, continue a stopped upload and not store the same thing twice."
difficulty: Advanced
readingTime: 5
tags:
  - Object Storage
  - Scalability
  - Distributed Systems
  - Performance
prerequisites:
  - Object Storage and the Direct-Upload Pattern
  - Hash functions basics
related:
  - Object Storage and the Direct-Upload Pattern
  - Consistent Hashing
  - Distributed ID Generation
---

## Overview

I divided a 100 MB file into pieces, changed a little of it and counted what would need to be sent again:

| Change | Pieces of exactly 1 MB | Cut by the content |
|---|---|---|
| 1 byte at the beginning | **100.0 MB** | 0.9 MB |
| One phrase in the middle | 53.0 MB | **0.3 MB** |

With fixed pieces, one new byte pushes all the others, and every piece after it becomes different. This lesson shows the two ways of cutting, and when the simple one is enough.

The tests are in Node.js 24.

## Fixed Pieces: To Continue

The most common reason for dividing is another: the network falls. Without pieces, a failure at 99% loses everything.

```mermaid
sequenceDiagram
    participant C as Phone
    participant S as Server
    participant A as Storage
    C->>S: Start, 214 MB
    S-->>C: Upload 9, addresses of 22 parts
    C->>A: Parts, 4 at a time
    Note over C,A: The network falls at part 15
    C->>S: What is missing from upload 9?
    S-->>C: 15 to 22
    C->>A: The rest
    C->>S: Finish
```

In S3 this is called *multipart*: parts from 5 MB (the last one can be smaller), up to 10 thousand. Each part has its signed address: see [Direct Upload](object-storage-and-direct-upload).

For files that **do not change**, such as photos and videos, stop here.

## Cutting by the Content

If the file changes, such as a document or a virtual disk, let the content itself say where to cut. The function looks at the last bytes and cuts when a number calculated from them has a certain pattern:

```javascript
const MIN = 256 * 1024;
const MAX = 4 * 1024 * 1024;

function split(data) {
  const chunks = [];
  let start = 0;
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    hash = ((hash << 1) + GEAR[data[i]]) >>> 0;
    const size = i - start + 1;
    if ((size >= MIN && hash >>> 12 === 0) || size >= MAX) {
      chunks.push(data.subarray(start, i + 1));
      start = i + 1;
      hash = 0;
    }
  }
  if (start < data.length) chunks.push(data.subarray(start));
  return chunks;
}
```

`GEAR` is a table with 256 random numbers, always the same. The pattern of 20 zero bits appears, on average, every 1 MB. The minimum and the maximum avoid very small or giant pieces.

As the cut depends only on the bytes near it, a change disturbs its piece, and the following cuts fall in the same places as before.

It costs processing: about 130 MB per second in this code. Optimized versions (FastCDC) are much faster.

## Not Storing Twice

Calculate the SHA-256 of each piece, and use it as the name. Equal pieces have equal names:

1. The phone sends the list of hashes.
2. The server answers which ones it does not have.
3. The phone sends only those.
4. The file becomes a **list of hashes** in the right order.

A new version of the file is a new list, and almost all the pieces are already there. The history of versions becomes cheap.

Two cares:

- **"I already have it" is information.** If the question is valid for all the users, somebody discovers whether a certain document exists in your system. And whoever only knows the hash could claim the file. Make the comparison **only among the files of the same user**.
- **Check the hash on the server** upon receiving. Otherwise, somebody saves a wrong content under the name of another.

## Deleting

A piece can belong to several files, so deleting a file does not delete its pieces. From time to time, look for the pieces that no list uses, and delete only the ones that are more than some days old. Without this waiting, you delete the piece of an upload that is still finishing.

## Trade-offs

- **Fixed pieces**: simple and supported by the storage itself, and an insertion changes everything after it.
- **By the content**: resends little, and costs processing and more code.
- **Small pieces** save more network, and create more names to keep.

## Interview Questions

- Why does one byte at the beginning change all the fixed pieces?
- How does the phone know where to continue from?
- What can leak when the comparison is among all the users?
- Why not delete the pieces together with the file?

## References

- [Rabin, M. O. — "Fingerprinting by Random Polynomials" (Harvard, 1981) — the rolling-hash technique behind content-defined chunking](https://web.archive.org/web/20241221003415/http://www.xmailserver.org/rabin.pdf)
- [AWS S3 Documentation — Uploading and copying objects using multipart upload](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)
- [Dropbox Tech Blog — "Rewriting the heart of our sync engine"](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)
- [rsync — "The rsync algorithm" (Andrew Tridgell, Paul Mackerras)](https://rsync.samba.org/tech_report/)
- [Facebook Engineering — Zstandard: "Smaller and faster data compression with Zstandard"](https://engineering.fb.com/2016/08/31/core-data/smaller-and-faster-data-compression-with-zstandard/)
