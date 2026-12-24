---
version: 1.1
updatedAt: 2026-12-24
title: "Idempotency in Distributed Systems"
description: "A common way of using an idempotency key charged twice when the server went down in the middle. How to save the key before, pass it to the payment provider, and make a message consumer safe."
difficulty: Intermediate
readingTime: 8
tags:
  - Distributed Systems
  - Fault Tolerance
  - API Design
  - Data Consistency
  - Messaging
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
related:
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "The Saga Pattern"
    slug: saga-pattern
  - label: "Designing a Payment System"
    slug: payment-system-design
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
---

## Overview

The customer clicks on "Pay", the server charges the card, and goes down before answering. The customer tries again. In the version that many tutorials show, my test charged **twice**, even with an idempotency key. This lesson shows why, and the version that charged once.

An operation is idempotent when running it twice has the same effect as running it once. This matters because a client that receives no answer does not know if the request was lost, or if only the answer was. The only thing left is to try again.

I ran everything with PostgreSQL 18.

## What Is Already Idempotent

| Operation | Run twice |
|---|---|
| Set the name to "Ana" | same result |
| Delete order 5 | same result |
| Add 10 to the balance | **different** |
| Charge the card, send an email | **different** |

When possible, write the final value and not the change. When it is not possible, use a key.

## The Idempotency Key

The client creates a unique code **before the first attempt** and sends the same one in all the repetitions:

```
POST /payments
Idempotency-Key: 3f7d1b2e-9c04-4a55-b8e1-77a2d0c4e991
```

The server keeps the key in a table. The primary key guarantees that only one request wins:

```sql
CREATE TABLE idempotency_keys (
  key          uuid PRIMARY KEY,
  request_hash text NOT NULL,
  status       text NOT NULL DEFAULT 'in_progress',
  response     jsonb,
  locked_at    timestamptz NOT NULL DEFAULT now()
);
```

## The Error: Everything in One Transaction

The usual example opens a transaction, saves the key, charges, and closes the transaction. It seems safe, and has two problems:

| Test | What happened |
|---|---|
| 5 requests together | charged once, but 4 received an error of duplicate key |
| The server goes down after charging | the transaction is undone, **the key disappears**, and the next attempt charges again: 2 charges |

The database can undo its own work. It cannot undo a charge that already happened in another company.

## The Version That Worked

1. Save the key in its own transaction, before charging.
2. Charge, **sending the same key to the payment provider**.
3. Save the answer.

This command does step 1. It returns a row only for whoever can continue:

```sql
INSERT INTO idempotency_keys (key, request_hash)
VALUES ($1, $2)
ON CONFLICT (key) DO UPDATE SET locked_at = now()
WHERE idempotency_keys.status = 'in_progress'
  AND idempotency_keys.request_hash = excluded.request_hash
  AND idempotency_keys.locked_at < now() - interval '1 minute'
RETURNING key;
```

If it returns nothing, read the row and answer:

| Situation | Answer |
|---|---|
| Already finished | the saved answer |
| Still in progress | `409`, try again later |
| Same key with another content | `422` |

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant P as Payment provider
    C->>S: pay, key K
    S->>S: saves K
    S->>P: charge, key K
    Note over S: goes down
    C->>S: pay, key K (1 minute later)
    S->>P: charge, key K
    P-->>S: already charged, same answer
    S-->>C: paid
```

The part with `1 minute` handles the server that went down: after this time, one other request can take over. In my test, 5 requests together after the time ended resulted in one continuing and 4 receiving `409`. The provider was called twice in total, with the same key, and there was **one charge**.

This depends on step 2. Without a key at the provider, nobody can know if the first charge happened. Stripe, for example, accepts the header `Idempotency-Key`.

The minute must be longer than the longest time that the operation can take.

## In Messages

Kafka, RabbitMQ and SQS can deliver the same message more than once. Here everything stays in your database, so one single command solves it:

```sql
WITH new AS (INSERT INTO seen VALUES ($1) ON CONFLICT DO NOTHING RETURNING event_id)
UPDATE balance SET total = total + 10 WHERE id = 1 AND EXISTS (SELECT 1 FROM new);
```

I delivered 5 messages of 2 different events, at the same time. The balance was 20, and not 50. The record of the event and the change in the balance happen together, or neither happens.

## Common Errors

- **Creating the key only when repeating.** The first attempt had another key, or none.
- **Consulting the key on a replica.** It can be late and not have the key yet. Use the primary.
- **Consulting first and saving after**, in two commands. Two requests together pass.
- **Deleting the keys too early.** Someone who tries again the next day is charged again. Stripe keeps them for at least 24 hours.

## Trade-offs

- **One more write for each operation**, and a table to clean.
- **It needs the client to cooperate**, sending the same key.
- **It does not organize the order.** Two different operations can still arrive in the opposite order.

## Interview Questions

- Why can a client that received a timeout not know if the operation happened?
- Why does saving the key in the same transaction as the charge not protect against a crash?
- What should the server answer if the key is still in progress?
- How do you make a consumer that adds to a balance safe against repeated messages?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications" (O'Reilly, 2017)](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) — Chapter 11, "Stream Processing," section on exactly-once semantics.
- [Stripe, "Idempotent requests" (Stripe API Reference)](https://docs.stripe.com/api/idempotent_requests) — the documented contract for idempotency keys, including request-hash mismatch handling and the 24-hour retention window.
- [Brandur Leach (Stripe), "Designing robust and predictable APIs with idempotency"](https://stripe.com/blog/idempotency) — the primary-vs-replica read requirement and the reasoning behind the unique-constraint-based design.
- [Malcolm Featonby, "Making retries safe with idempotent APIs" (Amazon Builders' Library, 2021)](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-apis/) — client-request-token design and the recommendation to reject a reused token with mismatched parameters rather than silently execute it.
