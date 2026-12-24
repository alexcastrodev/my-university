---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Digital Wallet"
description: "Reading the balance and writing it back, 10 accounts went from 1 million to 4.5 million cents in 8 seconds. Locking in the wrong order, only 37 transfers passed. In the right order, 46,928. The transfer and the ledger of a wallet."
difficulty: Advanced
readingTime: 6
tags: [Data Consistency, ACID Transactions, Idempotency, Fault Tolerance]
prerequisites: ["Designing a Payment System", "Transactions, ACID, and Isolation Levels"]
related:
  - {label: "Designing a Payment System", slug: payment-system-design}
  - {label: "The Transactional Outbox Pattern", slug: outbox-pattern}
  - {label: "Transactions, ACID, and Isolation Levels", slug: transactions-acid-and-isolation-levels}
  - {label: "Idempotency in Distributed Systems", slug: idempotency}
---

## Overview

Ten accounts, 1 million cents in total, and 20 connections making transfers between them for 8 seconds. Money does not enter nor leave, so the total cannot change.

| How | Total at the end | Transfers |
|---|---|---|
| Read the balance, calculate, write | **4,509,102** | 84,194 |
| Conditional `UPDATE`, without a fixed order | 1,000,000 | **37** |
| Lock the two accounts in order of `id` | 1,000,000 | **46,928** |

The first created 3.5 million out of nothing. The second is right, and almost stops. This lesson shows the third, and why each part of it exists.

I ran the tests with PostgreSQL 18.

## What Went Wrong

**Read, calculate, write.** Two transfers read the balance 100 at the same time. One writes 90, the other writes 150. The first change disappears.

**Without an order.** Ana sends to Bia and, at the same time, Bia sends to Ana. Each transaction locks one account and waits for the other:

```mermaid
flowchart LR
    T1["Transfer 1: holds Ana"] -->|"waits"| B["Bia"]
    T2["Transfer 2: holds Bia"] -->|"waits"| A["Ana"]
    A -.-> T1
    B -.-> T2
```

It is a **deadlock**. PostgreSQL waits 1 second before looking for one, and cancels one of the two. With only 10 accounts, almost all the connections were waiting. In a real system there are more accounts, and the same happens around the most active ones.

## The Transfer

```sql
CREATE TABLE account (
  id      bigint PRIMARY KEY,
  balance bigint NOT NULL CHECK (balance >= 0)
);

CREATE TABLE entry (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id bigint NOT NULL,
  account_id  bigint NOT NULL REFERENCES account,
  amount      bigint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (transfer_id, account_id)
);
```

```sql
BEGIN;

SELECT 1 FROM account
WHERE id IN (7, 3)
ORDER BY id
FOR UPDATE;

UPDATE account SET balance = balance - 500
WHERE id = 7 AND balance >= 500;

UPDATE account SET balance = balance + 500
WHERE id = 3;

INSERT INTO entry (transfer_id, account_id, amount)
VALUES (91, 7, -500), (91, 3, 500);

COMMIT;
```

- **`ORDER BY id ... FOR UPDATE`**: everybody locks in the same order, so a circle does not form.
- **`balance >= 500`**: if zero rows change, there is no balance. Do `ROLLBACK`.
- **`CHECK (balance >= 0)`**: a last barrier, for the code that somebody will write next year.
- **`UNIQUE (transfer_id, account_id)`**: the same transfer sent twice is refused. See [Idempotency](idempotency).

## The Ledger

The balance says **how much**. The ledger (`entry`) says **why**. Each transfer writes two rows that add up to zero: it is double-entry bookkeeping, used for more than 500 years.

- Never change nor delete a row. An error is corrected with a new transfer, in the opposite direction.
- The sum of all the rows is always zero.
- The sum of the rows of an account is its balance.

Check the last two every day. If they do not match, stop and find out.

## Why Keep the Balance Too

| Adding up the history of an account | Time |
|---|---|
| 2 thousand rows | 0.2 ms |
| 1 million rows | **40.1 ms** |

For common accounts, adding up would be enough. For the account of a large store, no. Keep the balance and change it **in the same transaction** as the ledger.

## The Very Active Account

The account of the company receives from everybody, and each transfer waits for the previous one to release the row. Two ways out:

- **Divide it** into 10 sub-accounts, and choose one at random to receive.
- **Only write in the ledger**, and add up the balance from time to time. It serves for accounts that only receive.

## Two Databases

If the accounts are in different databases, one transaction does not cover both. Take out of the first, record "in transit", and put into the second, repeating until it works: see [Saga](saga-pattern).

Between the two steps, the money is in an account called "in transit", and not lost. Avoid this while one database is enough: 46 thousand transfers in 8 seconds, all in the same 10 accounts, is more than most need.

## Trade-offs

- **Lock in order**: right and simple, and the transfers of the same account wait.
- **Ledger and balance**: complete history and quick reading, and two places that need to match.
- **Integers in cents**: exact, and the rounding of percentages needs a written rule.

## Interview Questions

- Why does reading and then writing create money?
- How does the order of the locks prevent a deadlock?
- Why never correct a row of the ledger?
- What do you do with an account that receives a thousand transfers per second?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 12, "Digital Wallet"](https://bytebytego.com)
- [PostgreSQL Documentation — Explicit Locking (row-level locks and `SELECT ... FOR UPDATE`)](https://www.postgresql.org/docs/current/explicit-locking.html)
- [Square Engineering — "Books, an immutable double-entry accounting database service"](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/)
- [Stripe — "Ledger: Stripe's system for tracking and validating money movement"](https://stripe.com/blog/ledger-stripe-system-for-tracking-and-validating-money-movement)
