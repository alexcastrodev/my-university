---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Understand what "exactly once" means in Kafka: reading a message, writing the result to another topic and committing the offset either happen **together** or do not happen. And, above all, what is left out of this promise.

## Use Cases

- A service that reads `orders` and publishes `invoices`, and cannot publish the same one twice.
- Two messages that only make sense together: the debit and the credit.
- Deciding whether transactions solve your duplicates. Usually they do not.

## Deep Dive

### The problem

A program that copies 1,000 messages from one topic to another, committing the offset after sending, and killed twice in the middle of a batch:

| | In the destination | Different |
|---|---|---|
| without a transaction | **1,100** | 1,000 |
| with a transaction | **1,000** | 1,000 |

Without it, the batch had already been sent when the process died, and the offset had not. When it came back, it read and sent again.

### How it works

```java
producer.initTransactions();
while (running) {
    var records = consumer.poll(Duration.ofSeconds(1));
    if (records.isEmpty()) continue;
    producer.beginTransaction();
    for (var r : records) producer.send(new ProducerRecord<>("invoices", r.key(), convert(r.value())));
    producer.sendOffsetsToTransaction(nextOffsets(records), consumer.groupMetadata());
    producer.commitTransaction();
}
```

The trick is in `sendOffsetsToTransaction`: the offset is also a message, in an internal topic, so it can be part of the same transaction.

The `transactional.id` identifies the producer between restarts. When a new one starts with the same id, the broker refuses the old one. And `groupMetadata()` tells the broker in which division of the group this consumer received its partitions: an instance that froze, lost the partitions and came back has its transaction refused.

### The messages are there, just not visible

An aborted transaction erases nothing. The messages stay in the log, marked. Who decides whether to see them is the **consumer**:

| `isolation.level` | What it read |
|---|---|
| `read_uncommitted` (**default**) | debit 100, credit 100, **debit 50** |
| `read_committed` | debit 100, credit 100 |

The debit of 50 was from an aborted transaction. If the producer uses transactions and the consumer does not change this setting, the whole guarantee is worth nothing. In the copy above, whoever read with the default still saw 1,100.

### In Spring

```properties
spring.kafka.producer.transaction-id-prefix=billing-${HOSTNAME}-
spring.kafka.consumer.isolation-level=read_committed
```

The prefix must be **different in each instance**. With it, Boot makes the listener container open a transaction before calling your method, and include the offsets in it:

```java
@KafkaListener(topics = "orders", groupId = "billing")
void handle(Order order) {
    template.send("invoices", order.id(), invoiceFor(order));
    check(order);   // if it throws, the send does not count
}
```

A listener that sent and then failed, twice, and passed on the third attempt: in the topic there were 3 messages, and whoever used `read_committed` saw **1**.

One side effect: from then on, `template.send` outside a transaction throws `No transaction is in process`. Use `template.executeInTransaction(...)` or `@Transactional`.

### Your database is not in the transaction

```java
@Transactional
@KafkaListener(topics = "orders")
void handle(Order order) {
    repository.save(order);          // PostgreSQL
    template.send("invoices", ...);  // Kafka
}
```

These are **two** transactions, committed one after the other. If the process dies in between, one happened and the other did not. The same goes for sending an email or charging a card: the Kafka transaction does not undo any of it.

For the database, there are two ways out:

- **To write in the database and publish:** store the message in a table, in the same database transaction, and publish it afterwards (see `outbox-pattern`).
- **To consume and write in the database:** store the message id together with the data, with a unique constraint. The second time it arrives, the insert does nothing.

```sql
INSERT INTO processed_message (id) VALUES (?) ON CONFLICT DO NOTHING;
-- 0 rows: already handled, leave without doing the rest
```

The second one solves most cases, needs no Kafka transaction at all, and also covers the message that the **producer** sent twice.

### The cost

Messages of 200 bytes, one broker, three measurements each:

| Messages per transaction | Messages per second |
|---|---|
| no transaction | 604,000 to 1,038,000 |
| 1,000 | 258,000 to 465,000 |
| 100 | 78,000 to 107,000 |
| 10 | 6,800 to 10,200 |
| 1 | **510 to 1,080** |

What costs is the commit, not the message. In Spring there is one transaction per batch of the `poll` when the listener is a batch one, and one **per message** otherwise.

### A forgotten transaction stops everyone

A `read_committed` consumer only advances up to the start of the oldest open transaction. A producer opened one, sent a message and hung. Another producer, without any relation to it, wrote in the same partition right after. That second message was only delivered **15 s** later, with `transaction.timeout.ms` at 10 s: the broker only looks for expired transactions from time to time.

The default is 60 s. Do not make a slow call with the transaction open.

## Trade-offs

- **"Exactly once" is about the result in Kafka.** Your method can run several times. Anything it does outside Kafka is repeated as well.
- **It is worth it in Kafka to Kafka**: transformations, aggregations. Kafka Streams does all of this with `processing.guarantee=exactly_once_v2`.
- **From Kafka to a database, a message id with a unique constraint** is simpler, cheaper and covers more cases.
- **Latency goes up**: whoever reads with `read_committed` only sees the message after the commit. Large transactions give throughput and delay the delivery.
- **The producer is already idempotent by default** since Kafka 3.0: its own network retries do not duplicate. That does not cover your code calling `send` twice.

## Documentation Links

- [KIP-98: Exactly Once Delivery and Transactional Messaging](https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging) - doc
- [Spring for Apache Kafka: Exactly Once Semantics](https://docs.spring.io/spring-kafka/reference/kafka/exactly-once.html) - doc
- [Spring for Apache Kafka: Transactions](https://docs.spring.io/spring-kafka/reference/kafka/transactions.html) - doc
