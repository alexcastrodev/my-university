---
version: 1.1
updatedAt: 2026-12-24
title: "Stream Processing: Time and Windows"
description: "The network stopped for 5 minutes and the graph showed zero sales, and then 60 thousand in one minute. The time of the event against the time of arrival, how long to wait for the late ones, and the wrong clock of the phone."
difficulty: Advanced
readingTime: 5
tags:
  - Stream Processing
  - Event Time
  - Watermarks
  - Windowing
prerequisites:
  - Message Brokers: Queues vs Logs
related:
  - label: "Message Brokers: Queues vs Logs"
    slug: message-brokers-queues-vs-logs
  - label: "Change Data Capture"
    slug: change-data-capture
  - label: "Stream Joins and Exactly-Once Processing"
    slug: stream-joins-and-exactly-once
---

## Overview

The dashboard showed zero sales for 5 minutes, and then a peak of 60 thousand in a single one. The team was called. In reality, the sales were normal the whole time: only the network had stopped, and everything arrived together.

The dashboard counted by the time of **arrival**. This lesson shows how to count by the time at which each thing **happened**, and what to do with what arrives late.

The numbers are from a simulation with 600 thousand events in one hour.

## Two Times

- **Event time**: when it happened. It comes inside the message.
- **Processing time**: when your program received it.

| Minute | 19 | 20 to 24 | 25 | 26 |
|---|---|---|---|---|
| By arrival | 10,021 | **0** | **60,097** | 9,836 |
| By event | 10,072 | about 10,000 each | 10,107 | 9,888 |

Use the time of the event for everything that is about the **business**. The time of arrival is good for one question: "is my program receiving messages?".

It also protects reprocessing. If you read yesterday's messages again today, by arrival they would all be from today.

## Windows

A stream does not end, so you add up by pieces of time:

| Window | Example |
|---|---|
| Fixed | each minute: 10:00, 10:01 |
| Sliding | the last 5 minutes, updated every minute |
| Session | while the user is active, until 30 minutes without actions |

## How Long to Wait

It is 10:01. Can I close the window of 10:00? There may be messages on the way. The program uses a **watermark**: "I believe I have already received everything up to this time". In general, it is the largest time seen, minus a tolerance.

```mermaid
flowchart LR
    E["Event of 10:00:58, arrives late"] --> Q{"Has the watermark passed 10:01?"}
    Q -->|"no"| I["Enters the window"]
    Q -->|"yes"| L["Late: discard, correct or set aside"]
```

In the simulation, 2% were up to 2 minutes late and 0.2% more than 10 minutes, as phones without signal:

| Tolerance | Events that found the window closed |
|---|---|
| 0 s | 2.91% |
| 5 s | 1.44% |
| 60 s | 0.61% |
| 120 s | **0.18%** |

Waiting more loses less and delays the result. And it **never reaches zero**: some phone will turn on tomorrow.

So decide what to do with the late ones:

- **Discard and count how many.** Good for monitoring.
- **Correct the result already published.** Whoever reads needs to accept a number that changes.
- **Set them aside**, and calculate again at night in a [batch](batch-processing-in-distributed-systems). Good for invoices.

A common problem: if a partition stops receiving messages, the watermark does not advance, and **no window closes**. Configure the time to ignore a stopped source (`withIdleness`, in Flink).

## The Wrong Clock of the Phone

The time of the event comes from the user's device, and it can be wrong. Send three times: that of the event, that of sending, both by the phone, and note the arrival on the server.

`correct = event + (arrival - sending)`

With a clock 2 hours late, an event from 5 minutes before appeared as from 2 hours and 5 minutes before. With the correction, the error was 1 second, which was the time of the trip.

## Do You Need It?

Tools such as Flink and Kafka Streams keep the windows, the state and the recovery. For a few numbers, a table in the database with `GROUP BY` of the minute of the **event** solves it, and the late ones enter by themselves.

## Trade-offs

- **By event** is the right one, and requires deciding how long to wait.
- **By arrival** is simple, and lies when there is a delay.
- **Long windows** keep more data in memory.

## Interview Questions

- Why did the dashboard show a peak that did not exist?
- What is a watermark?
- What can you do with an event that arrives after the window closed?
- How do you correct the time of a phone with the wrong clock?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 12, "Stream Processing", sections "Uses of Stream Processing" and "Reasoning About Time"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Tyler Akidau — "The world beyond batch: Streaming 101" (O'Reilly Radar)](https://www.oreilly.com/radar/the-world-beyond-batch-streaming-101/)
- [Tyler Akidau — "The world beyond batch: Streaming 102" (O'Reilly Radar)](https://www.oreilly.com/radar/the-world-beyond-batch-streaming-102/)
- [Akidau et al. — "The Dataflow Model: A Practical Approach to Balancing Correctness, Latency, and Cost in Massive-Scale, Unbounded, Out-of-Order Data Processing" (VLDB 2015)](https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf)
- [Apache Flink documentation — "Generating Watermarks"](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/event-time/generating_watermarks/)
- [Apache Beam Programming Guide — "Windowing"](https://beam.apache.org/documentation/programming-guide/#windowing)
- [Apache Kafka documentation — "Windowing" in the Kafka Streams DSL](https://kafka.apache.org/documentation/streams/developer-guide/dsl-api.html#windowing)
