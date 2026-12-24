---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

RabbitMQ delivers messages between applications. In its default configuration with Spring, a single message with a problem was tried **6,741 times in 2 seconds** in my test. And one sent to the wrong address disappeared without an error. This lesson sets up the basics, and solves the two.

## Use Cases

- Send a task to be done later, by another application.
- Notify several systems about the same event.
- Prevent a bad message from blocking the queue.

## Deep Dive

I ran everything with Spring Boot 4.2 and RabbitMQ 4.4.

### The right dependency

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-rabbitmq</artifactId>
</dependency>
```

Until version 4.1 it was called `spring-boot-starter-amqp`. In 4.2 this name still exists, but no longer brings `RabbitTemplate`, and the code stops compiling.

### You do not send to a queue

```mermaid
flowchart LR
    P["Your code"] -->|"order.new.eu"| X{{"Exchange<br/>events"}}
    X -->|"order.*.eu"| Q1[("Queue<br/>europe")]
    X -->|"order.#"| Q2[("Queue<br/>audit")]
    Q1 --> C1["@RabbitListener"]
    Q2 --> C2["@RabbitListener"]
```

You send to an **exchange**, with a key. It looks at the bindings and copies the message to each queue that matches. In the key, `*` is exactly one word, and `#` is any number:

| Key sent | `order.*.eu` | `order.#` |
|---|---|---|
| `order.new.eu` | receives | receives |
| `order.eu` | no | receives |
| `order.a.b.eu` | no | receives |

There are two simpler types: `direct` (equal key) and `fanout` (copies to all).

### The code

```java
@Configuration
class Messaging {

    @Bean
    MessageConverter json() { return new JacksonJsonMessageConverter(); }

    @Bean
    TopicExchange events() { return new TopicExchange("events"); }

    @Bean
    Queue newOrders() {
        return QueueBuilder.durable("orders.new")
            .deadLetterExchange("").deadLetterRoutingKey("orders.dead")
            .build();
    }

    @Bean
    Queue deadOrders() { return QueueBuilder.durable("orders.dead").build(); }

    @Bean
    Binding binding() { return BindingBuilder.bind(newOrders()).to(events()).with("order.new.*"); }
}
```

```java
rabbit.convertAndSend("events", "order.new.eu", new Order(1, "ana"));

@RabbitListener(queues = "orders.new")
void receive(Order order) { ... }
```

Spring creates the queues when it connects. The JSON converter is necessary: without it, sending a record gave the error `SimpleMessageConverter only supports String, byte[] and Serializable payloads`.

### The message that never ends

When the listener throws an exception, the default is to return the message to the queue, and it comes back immediately. That is where the 6,741 attempts come from: the CPU at the maximum, and logs filling the disk.

```yaml
spring:
  rabbitmq:
    listener:
      simple:
        default-requeue-rejected: false
        retry:
          enabled: true
          max-retries: 2
          initial-interval: 200ms
```

With this, there were **3 attempts** (the first and 2 more), 200 ms apart, and the message went to `orders.dead`. Without the dead letter queue, it would be discarded. A broken JSON went to it too.

Create an alert for when `orders.dead` is not empty. Nobody looks at a queue spontaneously.

### The message that disappears

I sent with a wrong key: **no error**, and the message was lost. To know:

```yaml
spring:
  rabbitmq:
    publisher-confirm-type: correlated
    publisher-returns: true
    template:
      mandatory: true
```

```java
CorrelationData sent = new CorrelationData("order-1");
rabbit.convertAndSend("events", "order.new.eu", order, sent);
boolean accepted = sent.getFuture().get(5, TimeUnit.SECONDS).ack();
boolean withoutQueue = sent.getReturned() != null;
```

| Situation | `accepted` | `withoutQueue` |
|---|---|---|
| Everything right | yes | no |
| Wrong key | **yes** | **yes** |
| Exchange that does not exist | no | no |

See the second line: the confirmation alone is not enough.

### It will arrive twice

If the application falls after doing the work and before confirming, RabbitMQ delivers again. Write the listener so that repeating does no harm: save the identifier of the message with a unique key, in the same transaction.

### Messages from another language

A JSON without the headers of Spring worked in the listener, because it uses the type of the parameter. With `receiveAndConvert`, tell it the type, or it refuses:

```java
Order order = rabbit.receiveAndConvert("orders.new", 1000, new ParameterizedTypeReference<Order>() {});
```

## Trade-offs

- **One more server to take care of.** For a few tasks per minute, a table in the database that you already have may be enough.
- **The order is not guaranteed** with several consumers or with retries.
- **RabbitMQ or Kafka?** Tasks that disappear when done: RabbitMQ. A history that several systems read again: Kafka.

## Documentation Links

- Craig Walls, "Spring in Action", 5th Edition (Manning, 2019) — Chapter 8,
  "Sending messages asynchronously", section 8.2 "Working with RabbitMQ and
  AMQP", p. 192-201 — doc
- [RabbitMQ — AMQP 0-9-1 Model Explained (exchanges, queues, bindings, routing keys)](https://www.rabbitmq.com/tutorials/amqp-concepts) — doc
- [Spring AMQP Reference — Sending Messages (AmqpTemplate send/convertAndSend, default exchange and routing key)](https://docs.spring.io/spring-amqp/reference/amqp/sending-messages.html) — doc
- [Spring AMQP Reference — Message Converters (SimpleMessageConverter default, JacksonJsonMessageConverter, allowed-list patterns)](https://docs.spring.io/spring-amqp/reference/amqp/message-converters.html) — doc
- [Spring AMQP Reference — Polling Consumer (receive/receiveAndConvert, receiveTimeout)](https://docs.spring.io/spring-amqp/reference/amqp/receiving-messages/polling-consumer.html) — doc
- [Spring Boot Reference — Messaging with AMQP (spring.rabbitmq.* properties, MessageConverter bean detection, @RabbitListener)](https://docs.spring.io/spring-boot/reference/messaging/amqp.html) — doc
