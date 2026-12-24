---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a File Storage and Sync Service"
description: "A device asked what was new and lost a change forever, because of a common sequence. Renaming a folder with 200 thousand files took 1.8 s or 0.6 ms. The design of a Dropbox: tree, list of changes and conflicts."
difficulty: Advanced
readingTime: 5
tags:
  - Distributed Systems
  - Storage
  - Scalability
  - Consistency
  - Object Storage
prerequisites:
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Chunked Upload, Deduplication, and Delta Sync"
    slug: chunked-upload-deduplication-and-delta-sync
related:
  - label: "Chunked Upload, Deduplication, and Delta Sync"
    slug: chunked-upload-deduplication-and-delta-sync
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Designing a Notification System"
    slug: notification-system-design
  - label: "Change Data Capture (CDC)"
    slug: change-data-capture
---

## Overview

Each device keeps a number: "I have already seen up to change 57". On connecting, it asks for what came after. It looks impossible to fail. I tested with the usual sequence of the database (`bigserial`):

1. Transaction A gets number 1 and takes a while.
2. Transaction B gets number 2 and finishes.
3. The device asks, sees **2** and notes it down.
4. A finishes. The device asks for what came after 2, and nothing comes.

Change A **never** arrived. The file stays different on that device forever. This lesson shows the design of a service such as Dropbox, and how not to fall into this.

I ran the tests with PostgreSQL 18.

## The Design

```mermaid
flowchart LR
    A["Ana's laptop"] -->|"1. pieces"| O[("Object storage")]
    A -->|"2. new version"| M["Metadata"]
    M --> D[("PostgreSQL: tree and changes")]
    M -->|"3. something changed"| N["Warning"]
    N --> B["Ana's phone"]
    B -->|"4. what came after 57?"| M
    B -->|"5. pieces that are missing"| O
```

The bytes and the tree are separate systems. The pieces are explained in [Upload in Parts](chunked-upload-deduplication-and-delta-sync). First the pieces go up, and **then** the version is recorded. In the opposite order, another device would see a file whose content does not exist yet.

The warning says only "something changed". If it is lost, nothing happens: the device asks on opening and every few minutes.

## The Tree

| Renaming a folder with 200 thousand files | Time |
|---|---|
| Each file keeps the complete path | 1,766 ms |
| Each one keeps the parent and the name | **0.6 ms** |

With the parent, one row changes. `UNIQUE (parent_id, name)` prevents two files with the same name in the same folder.

Moving a folder requires one check: the destination cannot be inside the folder itself. Without it, a whole piece of the tree is disconnected.

## The List of Changes

The solution is a counter **per account**, changed in the same transaction as the file:

```sql
WITH a AS (
  UPDATE account SET last_seq = last_seq + 1
  WHERE id = 7
  RETURNING last_seq
)
INSERT INTO change (account_id, seq, node_id, action)
SELECT 7, last_seq, 42, 'renamed' FROM a;
```

The `UPDATE` locks the row of the account until the end. Change B waits for A, so the numbers appear in the order in which they become visible. In my test, the device received A and B.

The price is that two changes of the **same** account wait for each other. As they are from one person or team, it is not a problem.

A deleted file enters the list as well, as `deleted`. If you only delete the row, a device that was turned off never finds out, and can send the file back.

## Conflicts

Ana and Bia edit version 1 of a file, both offline. Each one sends the change saying which version she started from:

`UPDATE document SET version = 2, ... WHERE id = 42 AND version = 1`

The first changes one row. The second changes **zero**: somebody has already been here. Without this condition, the last one would delete the work of the first, without a warning.

And now? The service does not know how to join two spreadsheets. Dropbox does what is safe: keeps **both**, and the second becomes "report (conflicted copy of Bia).docx". The person decides. Joining automatically requires a format made for this, as in Google Docs.

## A Long Time Turned Off

A device returns after one year. Reading a million changes is slower than starting again. Keep the changes for some months. If the number is older than that, send the complete current tree, and the device compares it with what it has.

## Sharing

A shared folder belongs to several accounts, so it has its **own** counter, and each device follows its own account plus each shared folder. Check the permission on listing and also on delivering each file.

## Trade-offs

- **Counter per account**: the right order, and one write at a time per account.
- **Two copies in a conflict**: nothing is lost, and the person has work.
- **Keeping old versions**: saves people from mistakes and from ransomware, and occupies space. Define a deadline.

## Interview Questions

- How can a common sequence make a device lose a change?
- Why record the version only after sending the pieces?
- Why does a deleted file need to enter the list of changes?
- What does `AND version = 1` prevent?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 15, "Design Google Drive"](https://bytebytego.com)
- [Dropbox Tech Blog — "Rewriting the heart of our sync engine"](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)
- [Dropbox Tech Blog — "Low-latency notification of Dropbox file changes"](https://dropbox.tech/developers/low-latency-notification-of-dropbox-file-changes)
- [Dropbox Help — "What's a conflicted copy?"](https://help.dropbox.com/organize/conflicted-copy)
- [Google Drive API Documentation — "Notifications for resource changes"](https://developers.google.com/workspace/drive/api/guides/push)
- [Shapiro, Preguiça, Baquero, Zawirski — "Conflict-Free Replicated Data Types" (INRIA Research Report, 2011)](https://hal.science/inria-00609399)
