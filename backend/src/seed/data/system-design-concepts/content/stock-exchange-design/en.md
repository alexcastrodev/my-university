---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Stock Exchange"
description: "One thread, in JavaScript, matched 3.4 million orders per second. Why an exchange does not divide the work, how the order of arrival decides who sells, and how to rebuild everything from the log."
difficulty: Advanced
readingTime: 5
tags:
  - Low Latency
  - Concurrency Control
  - Distributed Systems
  - Fault Tolerance
  - Consensus
prerequisites:
  - Consensus and Coordination Services
  - Transactions, ACID, and Isolation Levels
related:
  - label: Consensus and Coordination Services
    slug: consensus-and-coordination-services
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
---

## Overview

I wrote an order book in JavaScript and gave it 2 million orders. **One thread** processed **3.4 million per second**, with 1.5 million trades made. An exchange with 1 billion orders per day has a peak of about 200 thousand per second.

So the difficult part is not the quantity. It is that the **order** decides who gains money, and everybody can ask for proof. This lesson shows the design that comes from this: one line, one thread, one log.

The test is in Node.js 24, only in memory, without network or disk.

## The Book

For each stock there are two lists: who wants to buy and who wants to sell, each with a price and a quantity.

The rule is **price first, then time**. The cheapest seller goes first. With equal prices, the one who arrived first.

```javascript
function buy(sellers, order) {
  const trades = [];
  while (order.quantity > 0 && sellers[0]?.price <= order.price) {
    const best = sellers[0];
    const quantity = Math.min(order.quantity, best.quantity);
    trades.push({ from: best.id, quantity, price: best.price });
    order.quantity -= quantity;
    best.quantity -= quantity;
    if (best.quantity === 0) sellers.shift();
  }
  return trades;
}
```

Ana and Bia sell 10 each, at 100. Caio wants 15:

| Who arrived first | Ana sells | Bia sells |
|---|---|---|
| Ana | **10** | 5 |
| Bia | 5 | **10** |

Swapping two orders changed who sold. This is why the order of arrival cannot depend on luck between threads.

In the code above, `sellers` is already ordered. In the test of 3.4 million I used one queue for each price, which avoids moving the whole list.

## The Design

```mermaid
flowchart LR
    G["Gateways: validate and check the balance"] --> S["Sequencer: gives a number to each order"]
    S --> L[("Log on several machines")]
    L --> M["Matching: one thread per stock"]
    M --> E["Trades"]
    E --> C["Clients, market data, accounting"]
    L --> M2["Copy, following"]
```

1. The **gateway** refuses invalid orders and reserves the money.
2. The **sequencer** puts all in a single line: order 1, 2, 3.
3. The **log** keeps the line, copied to other machines, **before** the matching.
4. The **matching** reads the line and has no other input.

## Why a Single Thread

Two threads in the same book would need locks. Taking and releasing locks, and moving data between processors, costs more than matching an order, which takes less than a microsecond.

To grow, divide by **stock**: each one has its book, and one does not depend on the other.

## Everything Can Be Redone

I ran the 2 million orders twice. The trades were **identical**, one by one. The same input, in the same order, gives the same output. With this:

- **Failure**: a copy reads the same log and is ready to take over.
- **Restart**: load yesterday's state and replay today's log.
- **Audit**: show exactly why Ana sold before Bia.

For this to work, the matching cannot look at the clock, draw numbers nor consult another service. If it needs the time, the time comes written in the order.

## The Speed

In a common site, 50 ms is good. Here, companies pay to be some microseconds closer. The cares are others: everything in memory, no memory allocation in the middle of the session, the process fixed on one processor, and binary messages. And what matters is the **worst** case, and not the average.

This is also why exchanges use C++, Java without garbage collection during the session, or hardware. The design is the same.

## What to Take to Your System

You will probably not write an exchange. But "one line, one thread, one log" serves for ticket sales, auctions and games: any place where many dispute the same thing and the order matters.

## Trade-offs

- **One thread**: simple, predictable and fast, and one stock has a limit.
- **Log before processing**: nothing is lost, and each order waits for the copy.
- **Everything in memory**: very fast, and starting requires replaying the log.

## Interview Questions

- Why does one thread win over several here?
- What decides between two sellers with the same price?
- What can the matching not do, so as to be repeatable?
- How does a copy take over without losing orders?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 13, "Stock Exchange"](https://bytebytego.com)
- Martin Fowler, ["The LMAX Architecture"](https://martinfowler.com/articles/lmax.html) — a real exchange built around a single-threaded business logic processor and event sourcing
- Martin Thompson, Dave Farley, Michael Barker, Patricia Gee, Andrew Stewart, ["Disruptor: High Performance Alternative to Bounded Queues for Exchanging Data Between Concurrent Threads"](https://lmax-exchange.github.io/disruptor/disruptor.html) (LMAX, 2011)
- [Aeron — Design Overview](https://github.com/real-logic/aeron/wiki/Design-Overview) — low-latency reliable UDP/multicast messaging used for replicating event streams across machines
