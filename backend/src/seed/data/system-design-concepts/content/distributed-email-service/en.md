---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Distributed Email Service"
description: "Searching one mailbox with an index only on the text took 29.6 ms. Including the owner in the index, 0.9 ms. Receiving without losing, listing, searching, and why your e-mail falls into spam."
difficulty: Intermediate
readingTime: 5
tags:
  - Messaging
  - Object Storage
  - Scalability
  - Data Modeling
prerequisites:
  - "Message Brokers: Queues vs. Log-Based Streaming"
  - "Object Storage and the Direct-Upload Pattern"
related:
  - {label: "Message Brokers: Queues vs. Log-Based Streaming", slug: message-brokers-queues-vs-logs}
  - {label: "Object Storage and the Direct-Upload Pattern", slug: object-storage-and-direct-upload}
  - {label: "Rate Limiting", slug: rate-limiting}
---

## Overview

An e-mail service seems to be a table with messages. It is almost this, with a detail that changes everything: **each query is about a single person**. Putting the owner first in each index gave this difference, with 2 million messages from 2 thousand people:

| Query | Without the owner in the index | With the owner |
|---|---|---|
| 50 most recent of the inbox | 1.6 ms | **0.1 ms** |
| Search for a word | 29.6 ms | **0.9 ms** |

In the first row, the index on the left had only the owner, without the folder and the date. This lesson shows the path of a message, and the part that nobody expects: making others accept your e-mails.

I ran the tests with PostgreSQL 18.

## The Path of a Message

```mermaid
flowchart LR
    R["Another server"] -->|"SMTP"| S["Receive"]
    S --> D[("Save")]
    D -->|"250 OK"| R
    D --> Q["Queue"]
    Q --> V["Spam and viruses"]
    V --> I["Folder and search"]
    I --> A["Warn the phone"]
```

**First save, then answer `250 OK`.** With this answer, the other server deletes its copy. If you answer before and fall, the message is lost forever and nobody finds out.

If something is wrong with you, answer with a `4xx` code. The other server tries again for days. SMTP was born with retries.

Spam, viruses and search come later, by a queue. The other server should not wait for them. The same message can arrive twice: use the `Message-ID` to recognize it.

## Saving

```sql
CREATE INDEX mail_box ON mail (user_id, folder, received_at DESC);

SELECT id, subject FROM mail
WHERE user_id = 7 AND folder = 1
ORDER BY received_at DESC
LIMIT 50;
```

- **Divide by user.** No query crosses two people, so it is the perfect key: see [Sharding](sharding-strategies-rebalancing-and-secondary-indexes).
- **The body and the attachments** go to object storage. The table keeps the subject, the first lines and the address.
- **Attachments repeat a lot.** The same PDF sent to 200 colleagues can be saved once, by the hash of the content.

**Counting the unread** took 0.5 ms, and 0.3 ms with an index only of the unread. For common mailboxes, count at the moment. A separate counter gets out of step sooner or later.

## Searching

A common text index finds the word in the messages of **everybody**, and then discards those that are not yours. In PostgreSQL, join the two:

`CREATE INDEX ON mail USING gin (user_id, tsv)`, with the `btree_gin` extension.

In a search engine, the equivalent is dividing the index by user. And here the order is by **date**: the person looks for the latest invoice, and not the "most relevant" one.

## Sending Is More Difficult

Writing to another server is easy. Being accepted is not. Three records in the DNS of your domain:

| | Says |
|---|---|
| **SPF** | which servers can send for me |
| **DKIM** | a signature that proves that the message was not changed |
| **DMARC** | what to do if the two fail, and where to send reports |

Without them, Gmail and Outlook refuse or send to spam. And there is **reputation**: a new address that sends 100 thousand messages on the first day looks like a robot. Increase little by little, stop writing to those that do not exist, and offer unsubscribing with one click.

Separate the domains: receipts and passwords on one, promotions on another. A bad campaign should not stop the password recovery.

For almost every company the answer is to use a ready service, such as SES, Postmark or Resend.

## Opening Safely

An e-mail is HTML written by a stranger. Remove the scripts, show it in an isolated `iframe` and load the images through your own server, so as not to tell the sender when and where the person opened it.

## Trade-offs

- **Dividing by user**: simple and scales well, and a giant mailbox stays on one machine.
- **Processing later**: receives quickly, and the message takes some seconds to appear.
- **A ready sending service**: good reputation from day one, and one more company with your data.

## Interview Questions

- Why save before answering `250 OK`?
- Why put the owner in the search index?
- What does each one say: SPF, DKIM and DMARC?
- Why separate the promotions from the password e-mails?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 8, "Distributed Email Service"](https://bytebytego.com)
- [IETF — RFC 5321, "Simple Mail Transfer Protocol"](https://datatracker.ietf.org/doc/html/rfc5321)
- [AWS SES Documentation — Warming up dedicated IP addresses](https://docs.aws.amazon.com/ses/latest/dg/dedicated-ip-warming.html)
- [Patrick O'Neil et al., "The Log-Structured Merge-Tree (LSM-Tree)" (Acta Informatica, 1996)](https://www.cs.umb.edu/~poneil/lsmtree.pdf)
