---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Decide what happens to a message that fails. In a queue it goes back to the end. In Kafka the partition is a sequence: either everyone behind waits, or the message leaves the line and the order is lost.

## Use Cases

- An invalid message arrived and the consumer has been stuck on it since.
- The payment service was out for 2 minutes, and nobody knows what happened to the messages of that period.
- "Paid" was handled before "created".

## Deep Dive

### The default discards the message

A listener that always fails for the message `bad`, with `good` right behind it in the same partition, and nothing configured:

| Time | |
|---|---|
| 0.1 s to 4.6 s | `bad`, **10 attempts** |
| 5.2 s | `good` is handled |

Spring tries 10 times in a row, writes an `ERROR` in the log and **moves on**. The message was not handled and is not kept anywhere other than the original topic, until it expires. If the database was out for 10 seconds, every message of that period is discarded this way.

### Wait, and then set aside

```java
@Bean
DefaultErrorHandler errorHandler(KafkaTemplate<?, ?> template) {
    var handler = new DefaultErrorHandler(
        new DeadLetterPublishingRecoverer(template), new FixedBackOff(1000, 3));
    handler.addNotRetryableExceptions(InvalidOrderException.class);
    return handler;
}
```

Boot uses this bean in all the listeners. After the 4 attempts, the message goes to `orders-dlt` (the *dead letter topic*), with the origin and the error in the headers: topic, partition, offset, exception and stack trace.

Three details:

- **`good` still waited 3.8 s.** This is on purpose: the order is kept.
- **Not every error deserves another attempt.** An invalid order will be invalid the fourth time too. Send it straight to the DLT with `addNotRetryableExceptions`.
- **The DLT needs at least as many partitions as the original topic**, because by default the message goes to the partition of the same number.

The interval between attempts must stay well below `max.poll.interval.ms` (5 min). Beyond that, the consumer leaves the group (see `kafka-consumer-groups-offsets-and-rebalancing`).

### Not holding up the others

```java
@RetryableTopic(attempts = "4", backOff = @BackOff(delay = 1000))
@KafkaListener(topics = "orders")
void handle(OrderEvent event) { ... }

@DltHandler
void failed(OrderEvent event) { ... }
```

The message that failed goes to another topic, waits there, and the main one continues. The price showed up in the test. `order 7: created` failed twice, because of a passing problem, and `order 7: paid` was right behind:

| Time | |
|---|---|
| 0.1 s | `order 7: created` fails |
| 0.7 s | `order 7: paid` **is handled** |
| 6.3 s | `order 7: created` fails again |
| 7.3 s | `order 7: created` is handled |

The payment of an order that did not exist yet. Same key, same partition, and the order was lost anyway, because the first one left the line.

Also note the 6 s until the first new attempt, when we asked for 1 s: the interval is a **minimum**.

| | Order is kept | The others wait |
|---|---|---|
| `DefaultErrorHandler` | yes | yes |
| `@RetryableTopic` | **no** | no |

Use `@RetryableTopic` when each message stands alone (sending an email, updating a search index) or when the event carries a version, and the consumer knows how to ignore an old one.

### The message that cannot even be read

If the error is in the **deserialization**, it happens inside `poll`, before the listener. The error handler does not receive the message, so it cannot skip it. One text message in a topic of integers, without protection:

> **239,503 errors** and 7.4 million lines of log in about 15 seconds, always at the same offset.

The disk fills up before anyone looks at the lag. The solution is to wrap the deserializer:

```properties
spring.kafka.consumer.value-deserializer=org.springframework.kafka.support.serializer.ErrorHandlingDeserializer
spring.kafka.consumer.properties[spring.deserializer.value.delegate.class]=org.springframework.kafka.support.serializer.JacksonJsonDeserializer
spring.kafka.consumer.properties[spring.json.trusted.packages]=com.example.orders
```

It catches the error and delivers it to the handler, which goes straight to the recoverer, without trying again. With this, the invalid message was set aside and the next one was handled normally.

To send it to the DLT, remember that the value is now a `byte[]`: the template used there needs a serializer that accepts it, such as `DelegatingByTypeSerializer`.

Treat this as **required** in any consumer. The topic is written by other teams, and it only takes one message.

### When everything fails

If the external service is down, sending thousands of messages to the DLT only changes where the problem is. In that case it is better to **stop reading**: the messages are safe in Kafka, and the lag shows the situation.

```java
// registry: KafkaListenerEndpointRegistry; "orders": the id of the @KafkaListener
registry.getListenerContainer("orders").pause();
```

Resume when the service comes back. A circuit breaker can make both calls.

### Someone has to look at the DLT

A DLT that nobody reads is the same as discarding, with more steps. Decide three things on the day you create it: an **alert** for any message that arrives, a **way to resend** it to the original topic after the correction, and a **retention** longer than your holidays.

## Trade-offs

- **Blocking or losing the order** is a business decision. For the balance of an account, block. For emails, separate.
- **Resending from the DLT also breaks the order**: the message arrives after those that came later. The handling needs to tolerate this.
- **Repeating requires being able to repeat.** If the listener charged and then failed when saving, the second attempt charges again (see `idempotent-endpoints-in-spring`).
- **`@RetryableTopic` creates topics**: several per listener, with their own consumers, and many companies do not let the application create topics.
- **A middle ground:** keep the keys that failed in a table, and send the next events with the same key to it as well. Only the problematic order stops. It is more code, and you have to write it.

## Documentation Links

- [Spring for Apache Kafka: Handling Exceptions](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html) - doc
- [Spring for Apache Kafka: Non-Blocking Retries](https://docs.spring.io/spring-kafka/reference/retrytopic.html) - doc
- [Spring for Apache Kafka: Serialization and Deserialization](https://docs.spring.io/spring-kafka/reference/kafka/serdes.html) - doc
