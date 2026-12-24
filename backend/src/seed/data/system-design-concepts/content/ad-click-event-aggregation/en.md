---
version: 1.1
updatedAt: 2026-12-24
title: "Designing Ad Click Event Aggregation"
description: "Counting per minute, 5 million clicks went from 433 MB to 64 MB, and the top 10 of one hour from 57 to 12 ms. Counting clicks that become an invoice: repeated, late, recalculated and explained to the client."
difficulty: Advanced
readingTime: 5
tags: [Batch Processing, Stream Processing, Data Modeling, Scalability]
prerequisites: ["The MapReduce Programming Model", "Message Brokers: Queues vs. Log-Based Streaming"]
related:
  - {label: "The MapReduce Programming Model", slug: mapreduce-programming-model}
  - {label: "Batch Processing in Distributed Systems", slug: batch-processing-in-distributed-systems}
  - {label: "Message Brokers: Queues vs. Log-Based Streaming", slug: message-brokers-queues-vs-logs}
---

## Overview

A client pays for each click on an ad. The system needs to show the clicks almost immediately, and charge the right value at the end of the month. They are two different needs, and it is a mistake to solve both with the same number.

I put 5 million clicks of one day in PostgreSQL 18, for about a thousand ads:

| | Each click | Count per minute |
|---|---|---|
| Space | 433 MB | **64 MB** |
| Rows | 5,000,000 | 1,118,861 |
| Top 10 of one hour | 57.3 ms | **12.4 ms** |

The count is smaller and faster. But whoever keeps only the count cannot recalculate anything. This lesson shows how to use both.

## The Calculation

1 billion clicks per day is about 11,600 per second, with peaks of 50 thousand. With 100 bytes each, 100 GB per day.

With 5 million per day, as in my test, it is 58 per second. One PostgreSQL is enough, and you can skip the queue.

## The Design

```mermaid
flowchart LR
    C["Click"] --> S["Server: record and redirect"]
    S --> K["Kafka"]
    K --> R[("Raw clicks, in files")]
    K --> A["Count per minute"]
    A --> D[("Counts")]
    R -->|"every day, recalculate"| D
    D --> P["Panel"]
    D --> F["Invoice"]
```

- **The raw clicks** are the truth. They are never changed.
- **The quick count** feeds the panel, some seconds later.
- **The daily recalculation** corrects the count, and only after it the invoice is made.

## Counting

```sql
CREATE TABLE click_minute (
  ad_id   bigint,
  minute  timestamptz,
  clicks  bigint NOT NULL,
  PRIMARY KEY (ad_id, minute)
);

INSERT INTO click_minute
SELECT ad_id, date_trunc('minute', at), count(DISTINCT click_id)
FROM click
WHERE at >= '2026-12-24 10:00' AND at < '2026-12-24 11:00'
GROUP BY 1, 2
ON CONFLICT (ad_id, minute) DO UPDATE SET clicks = EXCLUDED.clicks;
```

Two details:

- **`count(DISTINCT click_id)`**: the same click can arrive twice. The identifier is created at the moment of the click.
- **`clicks = EXCLUDED.clicks`**: it replaces, and does not add. You can run the same hour ten times, and the result is the same.

## Late and Repeated

A phone without a signal sends the click hours later. Use the time **of the click**, and not of the arrival: see [Time and Windows](stream-processing-time-and-windows).

The panel does not wait: it shows what arrived. The recalculation, on the following day, gets most of the late ones. After the invoice, define a rule: whatever arrives later enters as an adjustment in the next one. Never change an invoice already sent.

## A Very Popular Ad

Dividing the work by ad, the most famous one overloads one machine. Count in **two steps**: each worker adds up a part of the clicks, and a second one joins the partial sums. An ad with 1 million clicks becomes 10 numbers.

## Which Clicks to Charge

Part of the clicks comes from robots, from competitors and from fingers that slipped. Do not delete them: **mark** them, with the reason. Thus, the rule can improve, and you can redo the month with the new rule and explain the difference to the client.

Record also with **which version** of the rule each number was calculated.

## Filters

The client wants to see by country, device and hour. Each combination multiplies the rows: 1,000 ads x 1,440 minutes x 20 countries x 3 devices is 86 million per day.

Prepare the two or three most used combinations. For the rest, a [columnar database](column-oriented-storage-for-analytics) reads the raw clicks quickly.

## Privacy

IP and user identifiers are personal data. Keep them for the time necessary to look for fraud, and then delete them. The counts do not need them.

## Trade-offs

- **Only raw**: always possible to recalculate, and heavier to consult.
- **Only counts**: light, and an error stays forever.
- **Both**: the best of each, and the numbers of the panel and of the invoice can differ. Tell the client.

## Interview Questions

- Why keep the raw clicks if the count is enough for the panel?
- Why replace the count, and not add?
- A click arrives after the invoice. What do you do?
- Why mark false clicks, and not delete them?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 6, "Ad Click Event Aggregation"](https://bytebytego.com)
- [Nathan Marz, "How to beat the CAP theorem" (2011) — the batch layer / speed layer split that became the Lambda Architecture](http://nathanmarz.com/blog/how-to-beat-the-cap-theorem.html)
- [Apache Flink Documentation — Timely Stream Processing: event time, processing time, and watermarks](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/time/)
- [Uber Engineering — "Real-Time Exactly-Once Ad Event Processing with Apache Flink, Kafka, and Pinot"](https://www.uber.com/blog/real-time-exactly-once-ad-event-processing/)
