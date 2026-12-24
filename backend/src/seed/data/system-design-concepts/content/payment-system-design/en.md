---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Payment System"
description: "With 2% of the answers lost, trying again charged 210 customers twice, out of 10 thousand payments. With an idempotency key, none. The states of a payment, the webhook and the daily check against the provider."
difficulty: Advanced
readingTime: 6
tags:
  - Data Consistency
  - ACID Transactions
  - Distributed Systems
  - Fault Tolerance
  - Idempotency
prerequisites:
  - "Transactions, ACID, and Isolation Levels"
  - "The Transactional Outbox Pattern"
related:
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Designing a Digital Wallet"
    slug: digital-wallet-design
---

## Overview

You ask the provider to charge a card and the answer does not arrive. Was it charged or not? I simulated 10,000 payments in which 2% of the answers were lost **after** the charge. Trying again without care made **10,210 charges**. With an idempotency key, 10,000.

The traffic of a payment system is usually small: 1 million per day is 12 per second. The difficulty is being right when something fails halfway.

## The Design

```mermaid
sequenceDiagram
    participant C as Customer
    participant S as Your server
    participant P as Provider
    C->>S: Pay order 42
    S->>S: Save the payment as created
    S->>P: Charge, with key pay_42
    P--xS: The answer is lost
    S->>P: Charge, with the same key
    P->>S: The same answer as the first time
    P->>S: Webhook: payment confirmed
```

**You do not see the card.** The page of the provider collects the number and gives you a code (*token*). Storing card numbers brings the rules of PCI DSS, and a leak that ends companies.

## Three Rules

**1. Save before charging.** If the server falls after the charge, there needs to be a record saying that something had begun.

```sql
CREATE TABLE payment (
  id              uuid PRIMARY KEY,
  order_id        bigint NOT NULL UNIQUE,
  amount_cents    bigint NOT NULL CHECK (amount_cents > 0),
  currency        char(3) NOT NULL,
  status          text NOT NULL DEFAULT 'created',
  provider_ref    text UNIQUE
);
```

The `UNIQUE` on the order prevents two payments for the same purchase, even with two clicks at the same time.

**2. Use the same key when trying again.** It is created together with the payment, and not at each attempt. See [Idempotency](idempotency).

**3. "I do not know" is a state.** A timeout is not a refusal. If you show "payment refused", the customer pays with another card and pays twice.

| State | Means | Next step |
|---|---|---|
| `created` | recorded, not sent | send |
| `processing` | sent, without a certain answer | ask the provider, or wait for the webhook |
| `succeeded` | charged | deliver the order |
| `failed` | refused for certain | let the customer try again |

A change only walks forward. An old webhook saying `processing` cannot undo a `succeeded`:

`UPDATE payment SET status = 'succeeded' WHERE id = $1 AND status IN ('created', 'processing')`

## The Webhook

The provider calls your address when something changes. Four cares:

- **Check the signature.** Without this, anybody confirms their own payment.
- **It arrives more than once** and out of order.
- **Answer quickly** and process later, by a queue.
- **It may not arrive.** Every few minutes, ask about the payments that have been `processing` for a long time.

Never confirm an order because the browser returned to the "thank you" page: the address can be typed by hand.

## Check Every Day

The provider sends a file with everything it charged. Compare it with your table:

| Difference | What probably happened |
|---|---|
| In the provider, not with you | the answer was lost, and nobody asked again |
| With you, not in the provider | confirmed without checking |
| Different amounts | rounding, currency, partial refund |

This check (*reconciliation*) finds the errors that all the previous rules let through. It is not optional.

## Money in Code

Save **integers in cents**, and the currency next to it. With decimal numbers, `0.1 + 0.2` gives `0.30000000000000004`. And there are currencies without cents, such as the yen, and with three decimal places, such as the Kuwaiti dinar.

A refund is a **new** record, and does not delete the payment. The accounting is in [Digital Wallet](digital-wallet-design).

## Trade-offs

- **One provider**: simple, and its failure is yours.
- **Two providers**: more approvals and more availability, and twice the checks. Do not try the second while the first is in doubt.
- **Writing your own** card processing: almost never.

## Interview Questions

- The provider did not answer. What do you show to the customer?
- Why is the key created with the payment, and not at each attempt?
- How can somebody use an unchecked webhook?
- What does the daily check find that the code did not?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 11, "Payment System"](https://bytebytego.com)
- [Stripe API Reference — Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Airbnb Engineering — "Avoiding double payments in a distributed payments system"](https://medium.com/airbnb-engineering/avoiding-double-payments-in-a-distributed-payments-system-2981f6b070bb)
- [Square Engineering — "Books, an immutable double-entry accounting database service"](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/)
