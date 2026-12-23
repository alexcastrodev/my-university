---
version: 1.0
updatedAt: 2026-12-23
title: "Deleting Personal Data: From DELETE to Crypto-Shredding"
description: "After DELETE and VACUUM, the email was still in the table file and in the transaction log. Where a person's data really is, how to delete by destroying only the key, and the backup that brought everything back."
difficulty: Advanced
readingTime: 12
tags:
  - Privacy
  - Security
  - Data Modeling
  - Backup
prerequisites: []
related:
  - label: "Event Sourcing and CQRS"
    slug: event-sourcing-and-cqrs
  - label: "Change Data Capture (CDC)"
    slug: change-data-capture
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
---

## Overview

A person asks for their account to be deleted. The law (GDPR in Europe, LGPD in Brazil) gives them this right in many situations, and in the GDPR the answer has a deadline: one month, which can be extended by two in complex cases.

The `DELETE` is the easy part. The same email is also in the backup, in the event log, in the data warehouse, in the search index, in the application log and at three suppliers. This lesson is about **finding** these copies and about a technique for the ones that cannot be changed: encrypt with one key per person, and delete the key.

This is about engineering. What to delete, what to keep and for how long is a decision for whoever handles the legal side.

## A DELETE Does Not Erase

In PostgreSQL 18, a table with 1,000 people, one of them with the email `segredo777@exemplo.pt`. After each step, I searched for the text directly in the files on disk:

| Step | `SELECT` finds it | Table file | Transaction log (WAL) |
|---|---|---|---|
| before | yes | yes | yes |
| `DELETE` | no | **yes** | yes |
| `VACUUM` | no | **yes** | yes |
| `VACUUM FULL` | no | no | **yes** |

`DELETE` marks the row as dead. `VACUUM` frees the space to be reused, but does not clean it: the bytes stay until another row takes the place. And the WAL, if you archive it to be able to restore to any moment, keeps everything for as long as the archive lasts.

For most cases this is acceptable: nobody reads it through the application, and it disappears with time. What matters is to **know** it, and to have a defined time for it to disappear.

## Where the Person Is

Before writing code, make the map. For each kind of data: where it is, why, and until when.

| Place | How it is deleted |
|---|---|
| Main database | `DELETE` or anonymize |
| Replicas | they follow the main one |
| Cache, search index | delete by key, or expire |
| Files (photos, PDFs) | delete, **including the old versions** of the bucket |
| Events in Kafka, event store | **they do not change** |
| Backups | **they do not change** |
| Data warehouse, spreadsheets | a process of its own, usually forgotten |
| Application logs | short retention; better not to write personal data |
| Suppliers | their API, and proof |

Shastri and colleagues studied what the GDPR demands of a database, and gave a name to one of the consequences: *metadata explosion*. For each piece of data, you need to store the owner, the purpose, the deadline and with whom it was shared. In their tests, adapting Redis, PostgreSQL and a commercial database resulted in poor performance for this type of query. That is why the map needs to be born with the system: afterwards it is expensive.

The rule that saves the most work is the oldest: **what you do not collect does not need to be deleted.**

## Delete or Anonymize

An invoice needs to be kept for years by legal obligation, and Article 17 itself makes an exception for this case. So "delete the person" is almost never a cascading `DELETE`. It is usually:

- **delete** what has no reason to exist any more: preferences, history, photo;
- **keep** what the law requires, separately and with restricted access;
- **anonymize** what is useful without the person: "a sale of 40 euros in March".

Careful with the word. Replacing the name with a code, while a table exists that undoes the exchange, is **pseudonymization**, and Recital 26 says that this is still personal data. And a "customer 8841" with postal code, date of birth and gender is easy to identify again.

## What Cannot Be Changed: Delete the Key

In an event store, in a Kafka topic with long retention, or in a backup, there is no `DELETE`. The way out is to write the data **already encrypted**, with a different key for each person:

```mermaid
flowchart LR
    K[("Keys<br/>one per person")]
    A["Service"] -->|"1. get the key of 777"| K
    A -->|"2. encrypted event"| E[("Events, never change")]
    E --> B["Backup"]
    E --> W["Data warehouse"]
```

To delete the person, delete **one row**: their key. All the copies become useless at the same time, wherever they are. The name is *crypto-shredding*, and NIST describes the same idea for disks, with the name *cryptographic erase*.

In the test, person 777 had 5 encrypted events:

| | Readable events of 777 | Of another person |
|---|---|---|
| before | 5 | 5 |
| after deleting the key | **0** (the 5 rows are still there) | 5 |

```java
byte[] encrypt(SecretKey personKey, byte[] text, String personId) throws GeneralSecurityException {
    byte[] iv = new byte[12];
    random.nextBytes(iv);                                         // SecureRandom, new each time
    var cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, personKey, new GCMParameterSpec(128, iv));
    cipher.updateAAD(personId.getBytes(UTF_8));                   // ties the text to its owner
    byte[] body = cipher.doFinal(text);
    return ByteBuffer.allocate(12 + body.length).put(iv).put(body).array();
}
```

It costs little: 1.1 µs to encrypt and 1.0 µs to decrypt 200 bytes, which become 228. The `updateAAD` prevents someone from copying the content of one person to the row of another: when decrypting with a different id, it fails with `Tag mismatch`.

## The Backup That Brings It Back

The most common mistake is to keep the keys in the same database. I made two backups before deleting the key, and restored each one afterwards:

| Backup | Readable events of the person deleted |
|---|---|
| of everything | **5** |
| without the keys table | **0** |

With the keys in the backup, restoring undoes the deletion. So:

- **The keys live in another place**, with its own backup and a **short** retention, 30 days for example. After that time, the deletion is definitive.
- **Losing the keys is losing the data of everybody.** The short backup exists for that reason. Test restoring it.
- **Encrypt the keys** with a master key, in a KMS. One KMS key per person is too expensive.
- **After restoring any backup, delete again** those who asked since then. For that you need a list of the ids deleted, kept outside the backup. It is the easiest step to forget, and the most embarrassing one: the person who left receives a promotional email.

## What Stops Working

- **Searching.** `WHERE email = ?` does not work on encrypted text. For exact search, keep next to it an HMAC of the value, with a separate key. For "contains", there is no simple solution. And the HMAC must be deleted together: it still identifies the person.
- **Copies already opened.** A search index or a report that stored the readable text continues to have it. The key only protects what stayed encrypted, so these places need the deletion event.
- **Data about two people**, like a message. With whose key? Decide before.

For this reason, encrypt only the **personal fields** of the event. The rest (`order 42, 40 euros`) stays readable, and the projections continue to work after the deletion, showing "deleted customer".

## Putting It Together

1. The request creates a record with a date and a deadline.
2. The main service deletes or anonymizes, deletes the key, and publishes `PersonDeleted` in the same transaction (see `outbox-pattern`).
3. Each service that has a copy listens, deletes its own, and **confirms**.
4. An alert goes off when a confirmation is missing after a few days.
5. The record is kept as proof: the id, the date and who confirmed. Without the data deleted.

And one test that runs always: create a person with a unique name, use the system, ask for the deletion, and then **search for that name** in the database, in the index, in the files and in the logs. It finds the copy that nobody put on the map.

## Trade-offs

- **Crypto-shredding is for what does not change.** In a common table, `DELETE` is simpler and does not cost you the search.
- **Personal data outside the event** is the simplest alternative: the event carries only the id, and the name lives in a normal table. You lose the history of the data, and gain a `DELETE`. Prefer this when starting from scratch.
- **Is an encrypted text without a key still personal data?** Authorities and lawyers discuss it. Combine it with a real expiry date for the backups, and do not depend only on this argument.
- **Encryption ages.** A copy kept for 30 years may be read in the future. The expiry date also solves this.
- **Immediate deletion makes mistakes definitive.** Many systems disable the account, wait a few days, and only then delete. Tell the person.

## Interview Questions

- After a `DELETE` in PostgreSQL, where can the data still be?
- How would you delete a person from a Kafka topic with infinite retention?
- Why should the keys not be in the same backup as the data?
- What is the difference between anonymizing and pseudonymizing?
- How would you prove that a deletion reached all the services?

## References

- [GDPR, Article 17: Right to erasure](https://gdpr-info.eu/art-17-gdpr/)
- [GDPR, Article 12: deadlines for answering the data subject](https://gdpr-info.eu/art-12-gdpr/)
- [Shastri et al., "Understanding and Benchmarking the Impact of GDPR on Database Systems" (PVLDB 2020)](https://www.vldb.org/pvldb/vol13/p1064-shastri.pdf)
- [NIST SP 800-88 Rev. 2: Guidelines for Media Sanitization (cryptographic erase)](https://csrc.nist.gov/pubs/sp/800/88/r2/final)
