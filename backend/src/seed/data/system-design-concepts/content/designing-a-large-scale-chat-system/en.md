---
version: 1.1
updatedAt: 2026-12-24
title: Designing a Large-Scale Chat System (Slack-like)
description: "The connection fell for some seconds and 100 of 300 messages disappeared. The design of a chat: WebSocket to be quick, the database to not lose, and a number in each message to discover what is missing."
difficulty: Intermediate
readingTime: 6
tags:
  - System Design Interviews
  - Real-Time Systems
  - WebSockets
  - Messaging
  - API Design
prerequisites:
  - Basic client-server networking
  - REST APIs
  - Relational vs. NoSQL databases basics
related:
  - label: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence"
    slug: scaling-real-time-messaging-ordering-and-fan-out
  - label: CAP Theorem
    slug: cap-theorem
  - label: Load Balancing Strategies
    slug: load-balancing-strategies
---

## Overview

I sent 300 messages through Redis Pub/Sub to a connected client. The connection fell between message 100 and message 200. On returning, it received the new ones and never knew about the **100 that it lost**.

A phone changes network, enters an elevator, closes the application. In a chat, falling is normal. The design starts from this: the connection serves to be **quick**, and the database serves to **not lose**.

I ran the test with Redis 8 and Node.js 24.

## The Design

```mermaid
flowchart LR
    A["Ana"] <-->|"WebSocket"| G1["Server 1"]
    B["Bia"] <-->|"WebSocket"| G2["Server 2"]
    G1 --> D[("Messages")]
    G1 --> P["Redis: warns the servers"]
    P --> G2
    D --> N["Push, if offline"]
```

Sending a message:

1. Ana sends, with an identifier created **by the phone**.
2. The server saves it in the database, with the next number of the conversation.
3. It answers Ana: "saved, number 58". Only now does the first check mark appear.
4. It warns the server where Bia is connected.
5. If Bia is not connected, it sends a push.

If the answer of step 3 is lost, the phone sends again. As the identifier is the same, the database refuses the second.

## The Tables

```sql
CREATE TABLE message (
  chat_id   bigint,
  seq       bigint,
  client_id uuid NOT NULL,
  sender_id bigint NOT NULL,
  body      text NOT NULL,
  sent_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, seq),
  UNIQUE (chat_id, client_id)
);
```

The primary key already leaves the messages of a conversation together and in order. To load the history: `WHERE chat_id = 7 AND seq < 1200 ORDER BY seq DESC LIMIT 50`.

## Coming Back After a Fall

The phone keeps the last number of each conversation. On reconnecting, it asks "what came after 100?".

| Connection down between 100 and 200 | Received, of 300 |
|---|---|
| Only Pub/Sub | **200** |
| Asking for what came after the last number | **300** |

The number also discovers a gap with the connection open: if 58 arrived after 56, ask for 57.

With this, the quick channel can fail as it wants. It is only a warning.

## Why WebSocket

With 100 thousand people asking every 3 seconds "is there something new?", there are **33 thousand requests per second**, almost all of them empty. With a WebSocket, only the messages travel.

The price is a server with **state**: it holds the connections. On updating the version, all fall and return together. Close them little by little, and make the phone wait a random time before returning.

If only the server sends, such as notifications, *Server-Sent Events* is simpler.

## Small Things That Weigh

- **Typing... and online**: do not save in the database. They can be lost.
- **Read up to**: save **one number** per person and conversation, and not a mark on each message.
- **Photos and videos**: the phone sends straight to the [storage](object-storage-and-direct-upload), and the message carries only the address.
- **Several devices**: each one has its last number.
- **Permission**: check on each message that the person belongs to the conversation, and not only on connecting.
- **Delete**: mark as deleted, and keep the number. A missing number looks like a loss.

Large groups and more traffic are in [Ordering and Fan-Out](scaling-real-time-messaging-ordering-and-fan-out).

## Start Small

One server, one PostgreSQL and WebSocket handle thousands of people. With a second server, add Redis to warn between them. Change the database only when the writes no longer fit.

## Trade-offs

- **Saving before confirming** costs some milliseconds, and never loses.
- **WebSocket** is immediate, and complicates deployments and balancing.
- **End-to-end encryption** protects the messages, and prevents search and moderation on the server.

## Interview Questions

- Why is Pub/Sub alone not enough for a chat?
- How does the phone discover that a message is missing?
- Why does the phone create the identifier of the message?
- How do you save "read up to here" at a low cost?

## References

- IETF, ["RFC 6455 — The WebSocket Protocol"](https://datatracker.ietf.org/doc/html/rfc6455)
- IGotAnOffer: Engineering, [System design mock interviews (YouTube)](https://www.youtube.com/@IGotAnOffer-Engineering)
- System Design Handbook, ["Slack System Design Interview: The Complete Guide"](https://www.systemdesignhandbook.com/guides/slack-system-design-interview/)
- MDN Web Docs, ["WebSockets API"](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API)
