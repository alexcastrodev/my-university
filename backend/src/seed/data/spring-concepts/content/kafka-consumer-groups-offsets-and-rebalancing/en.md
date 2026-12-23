---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Know what happens between "the message is in the topic" and "the message was handled": how a group divides the partitions, what the committed offset promises, and why a consumer that is merely slow can end up processing the same messages forever.

## Use Cases

- The lag grows although every instance is busy.
- After each deploy, some messages are handled twice, or a few disappear.
- Doubling the pods changed nothing.

## Deep Dive

### What a group shares

Each partition goes to **one** consumer of the group. With 6 partitions, the seventh instance sits idle. Two groups do not compete: each one has its own position and reads everything.

That position is the **offset**: the number of the next message to read, one per partition and group, stored in Kafka itself. The paper that presented Kafka explains the choice: the broker does not track what each consumer has read, so it stays simple, and going back to read again is just asking for an older offset.

```java
@KafkaListener(topics = "orders", groupId = "billing", concurrency = "3")
void handle(Order order) { ... }
```

`concurrency = "3"` creates three consumers in this instance. With two instances there are six, and that is the limit for 6 partitions.

### Messages without a key do not alternate

Ten thousand messages sent without a key, in a row, to a topic of 6 partitions:

| | |
|---|---|
| First 12 messages | all in partition 4 |
| Changes of partition | **2** |
| Partitions used | 2 of 6 |

The producer fills a batch for one partition before moving to another, because larger batches are cheaper. Over time it balances out, but do not count on "one for each".

With a key, the partition comes from its hash, and the messages of one order stay in order. Until someone adds partitions: going from 6 to 12, **493 of 1,000 keys** changed partition. The old messages stay where they were, so for a while the same order exists in two places. Create the topic with room to grow.

### Commit before or after

A consumer reading 1,000 messages, killed 3 times in the middle of a batch:

| When it commits | Handled | Lost | Repeated |
|---|---|---|---|
| before processing | 847 | **153** | 0 |
| after processing | 1,147 | 0 | **147** |

There is no third row. Losing is almost always worse, so commit after, and make the handling safe to repeat (see `idempotent-endpoints-in-spring`).

This is what Spring does by default: the listener container turns off the client's automatic commit and commits when the batch from each `poll` has been handled.

### Slow is treated as dead

The consumer has two deadlines:

- **`session.timeout.ms`** (45 s): without a heartbeat for that long, the process has died. The heartbeat comes from a separate thread.
- **`max.poll.interval.ms`** (5 min): the maximum time between two calls to `poll`. If it passes, the consumer leaves the group even though it is alive.

The second one creates the worst trap in Kafka. Two consumers, 200 messages of 50 ms each, and a limit of 3 s. Each `poll` brought about 100 messages, 5 s of work. After 30 s:

| | |
|---|---|
| Messages handled | **1,098** |
| Different messages | 200 |
| Commits refused | 4 |
| Lag | **200** |

Everyone works, nobody advances. The consumer is removed in the middle of the batch, its commit is refused, and the next one starts the same batch from the beginning.

The calculation to do is `max.poll.records` × the **worst** time of one message. With the default of 500 and 5 minutes, there is 600 ms for each one. A call to an external service that takes 1 s goes over it.

```properties
spring.kafka.consumer.max-poll-records=50
```

Reduce the batch first. Raising the deadline also works, but then a consumer that really hung takes longer to be noticed.

### Who stops when an instance joins

When someone joins or leaves, the partitions are divided again. A fourth consumer joining a group of 3, with 12 partitions, while **one of the three took 3 s per batch**. The longest pause in the partitions of the two fast consumers:

| Protocol | Partitions that stopped | Longest pause |
|---|---|---|
| `RangeAssignor` (classic) | **8 of 8** | 2.0 s |
| `CooperativeStickyAssignor` | 2 of 8 | 6.0 s |
| `group.protocol=consumer` | 2 of 8 | 1.2 s |

- **Classic:** everyone gives up everything and waits for the slowest. One slow consumer stops the whole group.
- **Cooperative:** only the partitions that change owner stop, but it takes two rounds, and each one waits for the slow consumer.
- **`consumer`** (KIP-848, ready since Kafka 4.0): the broker does the division and talks to each consumer separately. Nobody waits for anybody.

With all consumers fast, the result was different: the classic one did not go over 22 ms, and the new protocol left the partitions that moved without reading for 4 to 5 s, because the news arrives with the heartbeat, which is every 5 s by default. For most systems, what matters is not stopping the others.

```properties
spring.kafka.consumer.properties[group.protocol]=consumer
```

In a deploy that replaces the pods one by one, each exit and each entry is a division. With `group.instance.id` fixed per pod, one that comes back before `session.timeout.ms` receives the same partitions and nobody else notices.

### What to watch

**Lag** is how many messages are missing to reach the end. The number alone says little: 10,000 can be one second or one hour. Watch whether it **grows**, and convert it to time.

```bash
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group billing
```

Look per partition. One with high lag and the others at zero is a hot key or a stuck message, and more instances will not help.

## Trade-offs

- **More partitions** allow more consumers, but cost files and memory in the broker, and make each division longer.
- **`auto.offset.reset`** decides where a **new** group starts: `latest`, the default, ignores what is already there. The same rule applies to a group that was stopped for so long that its offset expired.
- **Handing the message to another thread** and returning quickly avoids the deadline, but the commit no longer says that the work is done. If the process dies, those messages are lost.
- **If order does not matter and each message is slow**, a queue is simpler: more workers, without the limit of partitions (see `spring-rabbitmq-messaging`).
- **The numbers here** are from a single broker on one machine. The proportion matters, not the exact milliseconds.

## Documentation Links

- [Kreps, Narkhede and Rao: Kafka, a Distributed Messaging System for Log Processing (NetDB 2011)](https://www.microsoft.com/en-us/research/wp-content/uploads/2017/09/Kafka.pdf) - doc
- [Apache Kafka Documentation](https://kafka.apache.org/documentation/) - doc
- [KIP-848: The Next Generation of the Consumer Rebalance Protocol](https://cwiki.apache.org/confluence/display/KAFKA/KIP-848%3A+The+Next+Generation+of+the+Consumer+Rebalance+Protocol) - doc
