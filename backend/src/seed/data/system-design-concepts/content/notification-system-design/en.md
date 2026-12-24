---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Notification System"
description: "The SMS provider became slow, and the last e-mail took 4.6 seconds in place of 0.1. The design of a notification system: one queue per channel, not sending twice, and not disturbing people."
difficulty: Intermediate
readingTime: 5
tags: [Messaging, Scalability, Fault Tolerance, API Design]
prerequisites: ["Message brokers basics", "Push notification protocols (APNs/FCM)"]
related:
  - {label: "Message Brokers: Queues vs. Log-Based Streaming", slug: message-brokers-queues-vs-logs}
  - {label: "Rate Limiting", slug: rate-limiting}
  - {label: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence", slug: scaling-real-time-messaging-ordering-and-fan-out}
---

## Overview

I put 100 e-mails and 100 SMS in the same queue, with 10 workers. The SMS provider became slow: 500 ms per message. The last **e-mail** left after **4.6 seconds**. With one queue for each channel, after **0.1 second**.

The e-mail had no problem. It was stuck behind the SMS. This lesson shows the design of a system that sends by several channels without one harming the other.

## The Design

```mermaid
flowchart LR
    A["Your services"] --> N["Notifications: who, what, preferences"]
    N --> D[("Sending table")]
    N --> Q1["E-mail queue"] --> W1["Workers"] --> P1["Provider"]
    N --> Q2["SMS queue"] --> W2["Workers"] --> P2["Provider"]
    N --> Q3["Push queue"] --> W3["Workers"] --> P3["APNs and FCM"]
```

1. A service says **what happened** (`order_shipped`, user 7), and not the text nor the channel.
2. The notification service looks at the preferences, chooses the channels and puts together the text.
3. Each channel has its own queue and its own workers.

| The last e-mail left after | |
|---|---|
| One queue for everything, 10 workers | 4,585 ms |
| One queue per channel, 5 workers each | **110 ms** |

Separate by **urgency** as well. A login code cannot wait behind 1 million promotions.

## Do Not Send Twice

Queues deliver again when something fails. The user receives two "Payment approved" and calls support.

Give a name to each sending, and let the database refuse the second:

```sql
CREATE TABLE sent (
  event_id bigint,
  user_id  bigint,
  channel  text,
  PRIMARY KEY (event_id, user_id, channel)
);

INSERT INTO sent VALUES (1, 7, 'email')
ON CONFLICT DO NOTHING;
```

With five equal requests at the same time, one was sent. If the `INSERT` changed zero rows, stop there.

There remains a doubt: the server can fall after recording and before sending. Record the state (`pending`, `sent`) and try the old `pending` ones again. If the provider accepts an [idempotency key](idempotency), send it. If it does not, choose: repeat or lose. For a login code, repeating is better.

## When the Provider Fails

| Answer | What to do |
|---|---|
| Timeout, `429`, `5xx` | try again, with increasing waits: see [Retries](retries-backoff-and-hedged-requests) |
| Nonexistent address, removed application | **do not** try, and delete the address |
| Many errors in a row | stop for some time, or use a second provider |

After some attempts, put the message in a separate queue, for a person to look at.

Give a deadline to each message. A login code of 10 minutes ago should not be sent.

"The provider accepted" does not mean "the user received". The real result comes later, by a webhook. Save it.

## Do Not Disturb

A person who turns off notifications almost never turns them on again.

- **Preferences by subject and channel**, checked at the time of **sending**, and not of creating.
- **Limit per person**: at most a few per day, except for security and payment.
- **Grouping**: "Ana and 12 people liked it", in place of 13 messages.
- **Time**: nothing at 3 in the morning, in the time zone of the **user**.
- **Unsubscribing with one click** in the promotional e-mails. Gmail and Yahoo require it from those who send a lot, and the law of many countries too.

## Security

Do not put the code nor private data in the text of the push: it appears on the locked screen. And let nobody fire SMS without a limit: there is a fraud that makes your system send thousands to expensive numbers.

## Trade-offs

- **One queue per channel** isolates the failures, and there are more queues to monitor.
- **Trying again** delivers more, and can repeat.
- **For a few e-mails per day**, one table and one worker solve it.

## Interview Questions

- Why does a slow provider delay the other channels?
- How do you avoid two equal notifications?
- Which errors should not be tried again?
- Why check the preferences at the time of sending?

## References

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Chapter 10, "Design A Notification System"](https://bytebytego.com)
- [Apple Developer Documentation — Sending notification requests to APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns)
- [Google — Firebase Cloud Messaging documentation](https://firebase.google.com/docs/cloud-messaging)
- [Tyler Treat — You Cannot Have Exactly-Once Delivery](https://bravenewgeek.com/you-cannot-have-exactly-once-delivery/)
