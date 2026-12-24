---
version: 1.1
updatedAt: 2026-12-24
title: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence"
description: "With one phone 300 ms late, the answer appeared before the question in all of the 5,000 pairs. How to number the messages of a conversation, divide the load without losing the order, and deliver to very large groups."
difficulty: Advanced
readingTime: 5
tags:
  - System Design Interviews
  - Real-Time Systems
  - Scalability
  - Message Ordering
  - Pub/Sub
prerequisites:
  - label: Designing a Large-Scale Chat System (Slack-like)
    slug: designing-a-large-scale-chat-system
  - WebSockets basics
  - Kafka partitioning basics
related:
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: Change Data Capture (CDC)
    slug: change-data-capture
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: Caching Strategies and CDNs
    slug: caching-strategies-and-cdns
  - label: Read/Write Splitting and CQRS-Lite
    slug: read-write-splitting-and-cqrs-lite
---

## Overview

Ana asks and Bia answers 200 ms later. The clock of Bia's phone is 300 ms late. Ordering by the time of the phone, the answer appeared **before the question** in all of the 5,000 pairs of my simulation.

This lesson continues the [chat design](designing-a-large-scale-chat-system) with the two problems of growth: keeping the order and delivering to many people.

I ran the database test with PostgreSQL 18.

## The Order: One Number per Conversation

The time does not serve to order: see [Logical Clocks](logical-clocks-and-ordered-ids). Number them on the server:

```sql
WITH c AS (
  UPDATE chat SET last_seq = last_seq + 1
  WHERE id = 1
  RETURNING last_seq
)
INSERT INTO message (chat_id, seq, client_id, sender_id, body)
SELECT 1, last_seq, $1, $2, $3 FROM c
RETURNING seq;
```

With 20 connections writing at the same time in the **same** conversation, 2,000 messages received the numbers from 1 to 2,000, without a gap and without repetition, in 377 ms.

This gives about 5,000 messages per second in one conversation. No group of people writes that much. And different conversations do not wait for each other.

You do not need an order between **different** conversations. This is what allows dividing the load.

## Dividing Without Losing the Order

Use the conversation as the key: of the partition in Kafka, of the shard in the database.

```mermaid
flowchart LR
    M1["chat 7: 1, 2, 3"] --> P1["Partition A"] --> W1["Worker 1"]
    M2["chat 9: 1, 2"] --> P2["Partition B"] --> W2["Worker 2"]
```

All the messages of one conversation pass through the same place, in order. Two cares:

- **Do not process a partition in parallel** inside the worker, or the order is lost there.
- **Increasing the number of partitions changes the destination** of the keys. For some time, messages of the same conversation are in two places. The number `seq` protects the screen from this.

## Delivering

First, know where each person is connected: a table in Redis, `user:7 -> server 2`, with a deadline renewed by the connection.

| Group | How to deliver |
|---|---|
| Two people or a small group | send to the server of each one |
| Thousands of people | each **server** subscribes to the group once, and passes it to its own |
| Millions, such as a live broadcast | send samples, or let the screen ask every few seconds |

The second reduces a lot: a group with 50 thousand connected people on 20 servers needs 20 sendings between servers, and not 50 thousand.

**Do not write one copy per person.** The message is saved once, and each member keeps only the number up to which they read. The unread ones are a subtraction: `last_seq - read_seq`.

## Slow Clients

A phone with a bad network receives slowly, and the messages accumulate in the memory of the **server**. Some hundreds of them can take it down.

Put a limit on the queue of each connection. When it is exceeded, close it. The phone reconnects and asks for what is missing by the number: nothing is lost.

In very active groups, join the messages of each 100 ms into a single sending.

## When a Server Falls

50 thousand phones try to return in the same second, and take down the next one. The phone must wait a random and increasing time: see [Retries](retries-backoff-and-hedged-requests).

## Trade-offs

- **Number per conversation**: simple and right, and one row that everybody in that conversation changes.
- **Partition by conversation**: keeps the order, and a giant conversation does not divide.
- **Joining sendings** saves a lot, and adds up to 100 ms.

## Interview Questions

- Why does the time of the phone not serve to order messages?
- Why does the order only need to exist inside a conversation?
- How do you deliver to a group of 50 thousand people?
- What do you do with a client that receives slowly?

## References

- Apache Kafka Documentation, ["Topics, Partitions, and Ordering Guarantees"](https://kafka.apache.org/documentation/#intro_topics)
- Redis Documentation, ["Pub/Sub"](https://redis.io/docs/latest/develop/interact/pubsub/)
- Debezium Documentation, ["Change Data Capture Tutorial"](https://debezium.io/documentation/reference/stable/tutorial.html)
- Discord Engineering, ["How Discord Stores Billions of Messages"](https://discord.com/blog/how-discord-stores-billions-of-messages)
- IGotAnOffer: Engineering, [System design mock interviews (YouTube)](https://www.youtube.com/@IGotAnOffer-Engineering)
