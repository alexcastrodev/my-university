---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Distributed Message Queue"
description: "Sending messages one by one, Kafka received 16 thousand per second. In batches of 128 KB, 1 million, on the same machine. The design of a queue: a file that only grows, partitions, copies and the consumer position."
difficulty: Advanced
readingTime: 5
tags:
  - Messaging
  - Distributed Systems
  - Fault Tolerance
  - Consensus
prerequisites:
  - "Message Brokers: Queues vs. Log-Based Streaming"
  - Consensus and Coordination Services
related:
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: Consensus and Coordination Services
    slug: consensus-and-coordination-services
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
---

## Overview

I sent 200-byte messages to a Kafka 4.3, with one broker and one partition, changing only the size of the batch:

| Batch | Messages per second |
|---|---|
| None, one by one | 16,457 |
| Up to 16 KB, waiting up to 5 ms | 416,667 |
| Up to 128 KB, waiting up to 5 ms | **1,059,883** |

64 times more, without changing the machine. This lesson shows the design that allows this. To choose between queue types, see [Queues and Logs](message-brokers-queues-vs-logs).

## A File That Only Grows

The central idea: a partition is a file. A new message goes to the end. Nothing is changed in the middle.

```mermaid
flowchart LR
    P["Producer"] -->|"batch"| F["0 | 1 | 2 | 3 | 4 | 5 | 6"]
    F --> A["Consumer A: reads from 6"]
    F --> B["Consumer B: reads from 2"]
```

- **Writing at the end** is what a disk does best.
- **Each consumer keeps only a number**: up to where it read. It is the *offset*.
- **Reading does not delete.** A slow consumer does not hinder the others, and you can go back and reprocess.
- **Deleting is cheap**: the file is divided into pieces, and the oldest pieces go away whole after a deadline.

The batch goes through the whole path without being opened: the producer builds and compresses it, the server saves it as it is, and the consumer opens it. There is one network trip and one write for hundreds of messages.

## Partitions

One partition has a limit, so a topic has several. The message goes to a partition by the **key**: all those of order 42 go to the same one.

- **There is only order inside a partition.**
- **One partition is read by one consumer of the group.** With 6 partitions, the seventh consumer does nothing.
- **A key with too many messages** overloads one partition.
- **Increasing the partitions** changes the destination of the keys, and the order of the old ones is broken for a while. Start with some slack.

## Not Losing

Each partition has copies on other servers, and one is the leader. The producer chooses when to consider it "saved":

| `acks` | Waits for | Loses when |
|---|---|---|
| `0` | nothing | anything fails |
| `1` | only the leader | the leader dies before copying |
| `all` | all the copies that are up to date | all of them are lost |

`all` alone deceives: if the other copies fell behind, "all" can be only the leader. Use 3 copies with `min.insync.replicas=2`, and then writing is refused with only one.

My test used `acks=all` with a **single** server, so there was no waiting for copies. With three, the time per batch increases.

## The Consumer

The order between processing and recording the offset decides what happens in a failure:

- **Record before**: a failure loses messages.
- **Record after**: a failure repeats messages. This is the most used.

So the consumer needs to accept repetitions: see [Idempotency](idempotency) and [Exactly Once](stream-joins-and-exactly-once).

A message that always fails stops the partition behind it. After some attempts, send it to another queue and continue.

Monitor the **lag**: how many messages the consumer is behind. If it only grows, consumers are missing.

## Do You Need One?

For some thousands of tasks per second, a table in PostgreSQL with `FOR UPDATE SKIP LOCKED` works very well, and the task enters in the same transaction as the data. Move to Kafka when there are several independent consumers, reprocessing or much more traffic.

## Trade-offs

- **Larger batches**: many more messages, and some milliseconds of waiting.
- **More partitions**: more consumers in parallel, and more files and less order.
- **More copies**: more security, and more disk and network.

## Interview Questions

- Why does the batch change the result so much?
- Why does a slow consumer not hinder the others?
- When can `acks=all` still lose a message?
- What limits the number of consumers working?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 4, "Distributed Message Queue"](https://bytebytego.com)
- [Jay Kreps, Neha Narkhede, and Jun Rao, "Kafka: a Distributed Messaging System for Log Processing" (LinkedIn, NetDB 2011)](https://notes.stephenholiday.com/Kafka.pdf)
- [Apache Kafka Documentation — Design (persistence, batching, push vs. pull, replication, delivery semantics)](https://kafka.apache.org/documentation/#design)
- [Confluent Engineering — "Hands-Free Kafka Replication: A Lesson in Operational Simplicity"](https://www.confluent.io/blog/hands-free-kafka-replication-a-lesson-in-operational-simplicity/)
