---
version: 1.1
updatedAt: 2026-12-24
title: "Object Storage and the Direct-Upload Pattern"
description: "Five uploads of 200 MB took the server to 1.2 GB of memory. Passing the data through in pieces, 121 MB. Sending straight to the storage, almost nothing. The signed address and the checks that it requires."
difficulty: Intermediate
readingTime: 5
tags:
  - Object Storage
  - Scalability
  - API Design
  - Event-Driven Architecture
prerequisites:
  - REST APIs
  - Message queues / brokers basics
related:
  - The API Gateway
  - Message Brokers: Queues vs. Log-Based Streaming
  - Change Data Capture (CDC)
  - Polyglot Persistence
---

## Overview

I sent five files of 200 MB at the same time to a Node.js 24 server, in two ways:

| How the server receives | Memory peak |
|---|---|
| Joins everything and then saves | **1,192 MB** |
| Passes each piece along (*stream*) | 121 MB |

Many frameworks do the first by default. The second solves the memory, but each byte still passes through your server, and occupies the network twice: in and out.

The third way is not to receive it. The phone sends **straight** to the storage, and your server only gives permission.

## What Object Storage Is

S3, R2, Google Cloud Storage and others keep files by a name. You save the whole object and read it, without a folder and without changing the middle. It is cheap, keeps copies in several places and accepts any quantity.

| Where | For what |
|---|---|
| Object storage | the bytes |
| Database | who owns it, name, size, type, state, where it is |

Files inside the database make backups and copies slow. For small and few things, such as an icon, it does no harm.

## The Signed Address

```mermaid
sequenceDiagram
    participant C as Phone
    participant S as Server
    participant A as Storage
    C->>S: I want to send photo.jpg, 3 MB
    S->>S: Check the permission and the size
    S->>S: Save as pending
    S-->>C: Address valid for 10 minutes
    C->>A: PUT with the bytes
    C->>S: Finished
    S->>A: Does it exist? What size?
    S->>S: Change to ready
```

```javascript
const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' });

const uploadUrl = await getSignedUrl(
  s3,
  new PutObjectCommand({
    Bucket: 'uploads',
    Key: `users/7/${randomUUID()}`,
    ContentLength: size,
  }),
  { expiresIn: 600 },
);
```

The server calculates a signature with its secret key, without even talking to the storage. Whoever has the address can do **that** operation, on **that** name, until the deadline.

The option on the first line avoids an error that is difficult to understand. By default, the current AWS SDK puts into the address the checksum of an **empty** body, and the storage refuses the real file with `BadDigest`. I tested it with SeaweedFS: with the option, the file of the declared size entered (`200`), and a larger one was refused (`403`).

## The Checks

- **You choose the name**, and it is random. If the name comes from the user, one overwrites the file of another.
- **Put the size in the signature** (`ContentLength`). Without this, the address accepts any size. The alternative is a `POST` with a policy, which accepts a range.
- **Do not believe the "finished"** of the phone. Ask the storage whether the object exists and its size.
- **The declared type can lie.** Look at the first bytes, and open images and documents in an isolated process.
- **The bucket is private.** To read, use another signed address or a CDN.
- **Serve the files from another domain.** An HTML or SVG sent by a user, opened on your domain, runs scripts as if it were you.
- **Allow the origin of your site** in the CORS of the bucket, or the browser refuses.

## What Is Left Halfway

The phone can ask for an address and disappear. Every day, delete the `pending` records that are more than 24 hours old, together with their objects. For uploads in parts, create a rule in the bucket that removes the incomplete ones: they do not appear in the list, and are charged.

To delete, first mark it in the database and then delete the object. In the opposite order, a failure leaves a record that points to nothing.

Large files need to continue from where they stopped: see [Upload in Parts](chunked-upload-deduplication-and-delta-sync).

## Trade-offs

- **Straight to the storage**: your server is free, and the checks come later.
- **Through the server, in pieces**: you check while it arrives, and pay with network and time.
- **For small files**, such as a 100 KB avatar, passing through the server is simpler.

## Interview Questions

- Why does joining everything in memory take down the server?
- Who can use a signed address?
- Why does the server choose the name of the file?
- How can an SVG sent by a user attack your site?

## References

- [AWS S3 Documentation — Uploading and copying objects using presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html)
- [Google Cloud Storage Documentation — Signed URLs](https://cloud.google.com/storage/docs/access-control/signed-urls)
- [AWS S3 Documentation — Amazon S3 Event Notifications](https://docs.aws.amazon.com/AmazonS3/latest/userguide/EventNotifications.html)
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2nd Edition (O'Reilly) — Chapter 2, "Data Models and Query Languages" (on matching storage to data shape)
