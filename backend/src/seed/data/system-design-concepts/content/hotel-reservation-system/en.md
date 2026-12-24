---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Hotel Reservation System"
description: "With 100 rooms and 1,000 people booking together, reading and then writing sold 1,000 reservations, and the counter showed 23. Locking the nights in order sold exactly 100. How to book a period, hold it during the payment, and not sell twice."
difficulty: Intermediate
readingTime: 6
tags:
  - Data Consistency
  - ACID Transactions
  - Concurrency Control
  - Scalability
prerequisites:
  - "Transactions, ACID, and Isolation Levels"
related:
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "Read/Write Splitting and CQRS-Lite"
    slug: read-write-splitting-and-cqrs-lite
---

## Overview

100 rooms, 3 nights, and 1,000 people pressing "book" together. I tested it on PostgreSQL 18:

| | Reservations sold | Counter in the table |
|---|---|---|
| Read, check in the code, write | **1,000** | 23 |
| Lock the nights, check, write | **100** | 100 |

The first version passes in every test with one person. Together, they all read the same number, all think that there is a room, and each one writes over the other.

The hotel is one of the few systems where the volume is not the problem. A chain with 1 million rooms makes a few reservations **per second**. The difficulty is being right.

## Requirements

- Search hotels and prices by period.
- Reserve a **type** of room, and not a number. The number is chosen at check-in.
- Hold the room for 10 minutes during the payment.
- Never sell more than there is, nor charge twice.

The search can be some seconds late. The reservation cannot.

## One Row per Night

```sql
CREATE TABLE inventory (
  room_type int,
  night     date,
  total     int NOT NULL,
  reserved  int NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND total),
  PRIMARY KEY (room_type, night)
);

CREATE TABLE reservation (
  id         uuid PRIMARY KEY,
  room_type  int NOT NULL,
  check_in   date NOT NULL,
  check_out  date NOT NULL CHECK (check_out > check_in),
  status     text NOT NULL DEFAULT 'held',
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);
```

A stay from the 10th to the 13th occupies **three** nights: 10, 11 and 12. The day of departure does not count, and somebody else can enter on it. Therefore, always `night >= check_in AND night < check_out`.

With one row per night, a period is only available if **all** of them are. In the test, with the night of the 11th full, a request from the 11th to the 14th was refused, and the nights 12 and 13 stayed intact.

## Reserving

```javascript
export async function book(client, { id, roomType, checkIn, checkOut }) {
  const stay = [roomType, checkIn, checkOut];
  await client.query('BEGIN');
  try {
    const inserted = await client.query(
      `INSERT INTO reservation (id, room_type, check_in, check_out)
       VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`,
      [id, ...stay]);
    if (inserted.rowCount === 0) {
      await client.query('ROLLBACK');
      return 'already received';
    }
    const { rows } = await client.query(
      `SELECT night, reserved < total AS free, $3::date - $2::date AS nights
       FROM inventory
       WHERE room_type = $1 AND night >= $2 AND night < $3
       ORDER BY night
       FOR UPDATE`, stay);
    const available = rows.length > 0 && rows.length === rows[0].nights
      && rows.every((row) => row.free);
    if (!available) {
      await client.query('ROLLBACK');
      return 'sold out';
    }
    await client.query(
      `UPDATE inventory SET reserved = reserved + 1
       WHERE room_type = $1 AND night >= $2 AND night < $3`, stay);
    await client.query('COMMIT');
    return 'held';
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
```

- **`FOR UPDATE`** makes whoever arrives later wait, and read the number already updated.
- **`ORDER BY night`** makes everybody lock in the same order.
- **The identifier comes from the screen**, created before the click. I sent the same request 20 times together: 1 reservation.
- **The `CHECK`** of the table is the last defense, for when somebody writes another path and forgets the rules.

## The Order Matters

| Three nights, 40 people together | Reservations per second | Deadlocks in 4 s |
|---|---|---|
| Nights locked in order | **3,600** | 0 |
| Each one in a random order | **7** | 45 |

Ana locks the 10th and wants the 11th. Bruno locked the 11th and wants the 10th. PostgreSQL takes one second to notice, and cancels one of them.

I also tried a single `UPDATE` for the three nights, without the `SELECT`. It is faster (4,400 per second), but in one of the runs there were **16 deadlocks**: an `UPDATE` does not promise the order in which it locks. If you use it, be prepared to try again.

And with everybody on the **same** night, it made between 1,200 and 1,800 per second. No real hotel gets close to that.

## Holding During the Payment

```mermaid
stateDiagram-v2
    [*] --> held: rooms subtracted
    held --> confirmed: payment
    held --> expired: 10 minutes
    confirmed --> cancelled: customer gives up
    expired --> [*]
```

A task looks for the expired ones, changes the status and returns the nights. And what if the payment arrives at the same moment? Each side changes the status **only if it is still** `held`:

`UPDATE reservation SET status = 'confirmed' WHERE id = $1 AND status = 'held'`

I fired both together: only one won, and the rooms were not returned twice. If the payment loses, refund it, or try to reserve again.

Never leave the transaction open waiting for the payment. It would hold the rows for minutes.

## Houses and Apartments

When each unit is unique, the database can prevent the crossing of periods by itself:

```sql
CREATE EXTENSION btree_gist;

CREATE TABLE stay (
  listing int,
  nights  daterange,
  EXCLUDE USING gist (listing WITH =, nights WITH &&)
);
```

Out of 200 equal requests, 1 was accepted. And leaving on the 13th with another person entering on the 13th works, because the end of the period is open.

## Searching

It is a hundred times more frequent than reserving, and can come from a cache or from a read copy. It shows "3 left", and the truth is checked on reserving. If it sold out, say it quickly and offer something similar.

## Selling More Than There Is

Hotels do this on purpose, because some people do not show up. Put the limit in the table (`total` of 105 for 100 rooms), and not hidden in the code. It is a decision of the business.

## Trade-offs

- **Locking in order**: simple and right. Whoever wants the same night waits.
- **Checking a version** and trying again: does not wait, and wastes work if the dispute is large.
- **Dividing the database by hotel** only when one is no longer enough: a reservation is always from one hotel only, so it divides well.

## Interview Questions

- How were 1,000 reservations sold with a counter of 23?
- Why not include the night of the departure day?
- Why lock the nights in order?
- What happens if the payment arrives when the reservation expires?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 7, "Hotel Reservation System"](https://bytebytego.com)
- [PostgreSQL Documentation — Constraints (Exclusion Constraints)](https://www.postgresql.org/docs/current/ddl-constraints.html)
- [PostgreSQL Documentation — Range Types: Constraints on Ranges](https://www.postgresql.org/docs/current/rangetypes.html)
- [H. T. Kung and John T. Robinson, "On Optimistic Methods for Concurrency Control" (ACM TODS, 1981)](https://dl.acm.org/doi/10.1145/319566.319567)
