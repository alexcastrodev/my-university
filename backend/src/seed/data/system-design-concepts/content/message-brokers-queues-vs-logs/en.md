---
version: 1.1
updatedAt: 2026-12-24
title: "Message Brokers: Queues vs. Log-Based Streaming"
description: "A queue deletes the message after delivery, and a log keeps it. In the test, one bad message stopped 89 good ones, and a common way of returning it to RabbitMQ repeated 6,474 times in 3 seconds. How to choose and what to configure."
difficulty: Intermediate
readingTime: 7
tags:
  - Distributed Systems
  - Streaming
  - Event-Driven Architecture
  - Messaging
prerequisites:
  - Message queues / brokers basics
  - Database replication basics
related:
  - label: Change Data Capture (CDC)
    slug: change-data-capture
  - label: The Transactional Outbox Pattern
    slug: outbox-pattern
  - Log Compaction
  - Event Sourcing
---

## Overview

One message with invalid data entered among 99 good ones. In Kafka, 10 were processed and the other 89 stayed waiting behind it. In RabbitMQ, the same: the bad message returned to the queue thousands of times per second. This lesson compares the two models and shows how to leave this situation.

A broker keeps messages between who sends and who receives. There are two models:

- **Queue** (RabbitMQ, SQS): the message is deleted after someone processes it.
- **Log** (Kafka): the message stays, and each reader keeps the position where it stopped.

I ran the tests with Kafka 4.3.1 and RabbitMQ 4.4.2.

## The Difference in Practice

```mermaid
flowchart LR
    P["Producer"] --> L["Log: 1, 2, 3, 4, 5"]
    L -->|"at 5"| A["Billing"]
    L -->|"at 2"| B["Reports"]
    P --> Q["Queue"]
    Q -->|"deletes after"| W["Worker"]
```

I sent 300 messages and only then created a new reader:

| | Old messages that it received |
|---|---|
| New group in Kafka | 300 |
| New queue in RabbitMQ | 0 |

With a log, you can correct a bug and process yesterday again. With a queue, what was processed no longer exists.

## Order

| Test with 300 messages, 3 consumers | Arrived out of order |
|---|---|
| Kafka, without a key | 180 |
| Kafka, all with the same key | 0 |
| RabbitMQ, one queue | 60 |

Kafka divides a topic into **partitions**, and guarantees the order only inside each one. Messages with the same key go to the same partition. Use as key what needs order, such as the number of the order.

The number of partitions is also the limit of consumers. With 3 partitions and 5 consumers in the same group, **2 received nothing**.

## The Bad Message

An error in the network goes away if you try again. Invalid data does not. Without a limit, the bad message comes back forever.

**In Kafka**, your code decides: after some attempts, write the message to another topic and continue. Frameworks such as Spring Kafka do this.

**In RabbitMQ**, quorum queues have a limit of deliveries. But the way of returning the message matters. I configured a limit of 3 and a queue for dead messages:

| How the consumer returned it | Attempts in 3 s | Went to the dead messages |
|---|---|---|
| `nack` with `requeue=true` | **6,474** | no |
| `reject` with `requeue=true` | 4 | yes |
| Closed the channel, or the connection went down | 4 | yes |
| `nack` with `requeue=false` | 1 | yes |

Since version 4.3, `nack` with return does not count for the limit. Code that worked in 4.2 can enter an endless loop after the update. Use `reject`, or `requeue=false` when you know that it will not work.

**Configure the queue of dead messages always.** The default limit is 20. Without that queue, the message was **deleted** after 21 attempts, without any warning.

## Which to Choose

| You need to | Use |
|---|---|
| Distribute tasks: send e-mail, resize image | queue |
| Different systems reading the same events | log |
| Read the past again | log |
| Tasks with very different durations | queue: a slow one does not hold the others |
| Order by customer or by order | log, with a key |

If you already have PostgreSQL and few messages, a table with `FOR UPDATE SKIP LOCKED` can be enough.

## Trade-offs

- **Both can deliver twice.** The consumer needs to be [idempotent](idempotency).
- **The log occupies disk** for the whole retention time.
- **In Kafka, changing the number of partitions changes the partition of the keys**, and breaks the order in that moment.
- **A queue that only grows** means that the consumers cannot keep up. Monitor its size, or the delay of the group in Kafka.

## Interview Questions

- What happens with 5 consumers in one group and 3 partitions?
- How do you guarantee the order of the events of one customer in Kafka?
- Why can a message with invalid data stop all the others?
- Why configure a queue of dead messages, even with a delivery limit?

## References

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Chapter 12, "Stream Processing," section "Transmitting Event Streams"
- [Apache Kafka Documentation — Introduction and Design](https://kafka.apache.org/documentation/#introduction)
- [Confluent — KRaft: Apache Kafka Without ZooKeeper](https://developer.confluent.io/learn/kraft/)
- [AWS: Kinesis Data Streams FAQ (How does it differ from Amazon SQS?)](https://aws.amazon.com/kinesis/data-streams/faqs/)
