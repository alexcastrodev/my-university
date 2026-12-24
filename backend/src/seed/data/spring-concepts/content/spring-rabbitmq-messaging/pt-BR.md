---
version: 1.3
updatedAt: 2026-12-24
title: RabbitMQ e Mensageria AMQP
summary: RabbitMQ com Spring: a mensagem tentada milhares de vezes, a que some sem erro, e como resolver as duas.
---
## Objective

O RabbitMQ entrega mensagens entre aplicações. Na configuração padrão com o Spring, uma única mensagem com problema foi tentada **6.741 vezes em 2 segundos** no meu teste. E uma enviada ao endereço errado sumiu sem erro. Esta lição monta o básico e resolve as duas.

## Use Cases

- Enviar uma tarefa para ser feita depois, por outra aplicação.
- Avisar vários sistemas sobre o mesmo evento.
- Impedir que uma mensagem ruim trave a fila.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e RabbitMQ 4.4.

### A dependência certa

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-rabbitmq</artifactId>
</dependency>
```

Até a versão 4.1, ela se chamava `spring-boot-starter-amqp`. Na 4.2 esse nome ainda existe, mas não traz mais o `RabbitTemplate`, e o código deixa de compilar.

### Você não envia para uma fila

```mermaid
flowchart LR
    P["Seu código"] -->|"order.new.eu"| X{{"Exchange<br/>events"}}
    X -->|"order.*.eu"| Q1[("Fila<br/>europe")]
    X -->|"order.#"| Q2[("Fila<br/>audit")]
    Q1 --> C1["@RabbitListener"]
    Q2 --> C2["@RabbitListener"]
```

Você envia para uma **exchange**, com uma chave. Ela olha as ligações (bindings) e copia a mensagem para cada fila que combina. Na chave, `*` é exatamente uma palavra, e `#` é qualquer quantidade:

| Chave enviada | `order.*.eu` | `order.#` |
|---|---|---|
| `order.new.eu` | recebe | recebe |
| `order.eu` | não | recebe |
| `order.a.b.eu` | não | recebe |

Há dois tipos mais simples: `direct` (chave igual) e `fanout` (copia para todas).

### O código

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

O Spring cria as filas ao conectar. O conversor de JSON é necessário: sem ele, enviar um record deu o erro `SimpleMessageConverter only supports String, byte[] and Serializable payloads`.

### A mensagem que não acaba nunca

Quando o listener lança uma exceção, o padrão é devolver a mensagem à fila, e ela volta na hora. Daí as 6.741 tentativas: a CPU no máximo e os logs enchendo o disco.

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

Com isso, foram **3 tentativas** (a primeira e mais 2), com 200 ms entre elas, e a mensagem foi para `orders.dead`. Sem a fila de mensagens mortas, ela seria descartada. Um JSON quebrado também foi para lá.

Crie um alerta para quando `orders.dead` não estiver vazia. Ninguém olha uma fila espontaneamente.

### A mensagem que some

Enviei com uma chave errada: **nenhum erro**, e a mensagem se perdeu. Para saber:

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

| Situação | `accepted` | `withoutQueue` |
|---|---|---|
| Tudo certo | sim | não |
| Chave errada | **sim** | **sim** |
| Exchange que não existe | não | não |

Veja a segunda linha: a confirmação sozinha não basta.

### Ela vai chegar duas vezes

Se a aplicação cai depois de fazer o trabalho e antes de confirmar, o RabbitMQ entrega de novo. Escreva o listener de forma que repetir não faça mal: grave o identificador da mensagem com uma chave única, na mesma transação.

### Mensagens de outra linguagem

Um JSON sem os cabeçalhos do Spring funcionou no listener, porque ele usa o tipo do parâmetro. Com o `receiveAndConvert`, diga o tipo, ou ele recusa:

```java
Order order = rabbit.receiveAndConvert("orders.new", 1000, new ParameterizedTypeReference<Order>() {});
```

## Trade-offs

- **É mais um servidor para cuidar.** Para poucas tarefas por minuto, uma tabela no banco que você já tem pode bastar.
- **A ordem não é garantida** com vários consumidores ou com novas tentativas.
- **RabbitMQ ou Kafka?** Tarefas que somem quando prontas: RabbitMQ. Um histórico que vários sistemas releem: Kafka.

## Documentation Links

- Craig Walls, "Spring in Action", 5th Edition (Manning, 2019) — Chapter 8,
  "Sending messages asynchronously", section 8.2 "Working with RabbitMQ and
  AMQP", p. 192-201 — doc
- [RabbitMQ — AMQP 0-9-1 Model Explained (exchanges, queues, bindings, routing keys)](https://www.rabbitmq.com/tutorials/amqp-concepts) — doc
- [Spring AMQP Reference — Sending Messages (AmqpTemplate send/convertAndSend, default exchange and routing key)](https://docs.spring.io/spring-amqp/reference/amqp/sending-messages.html) — doc
- [Spring AMQP Reference — Message Converters (SimpleMessageConverter default, JacksonJsonMessageConverter, allowed-list patterns)](https://docs.spring.io/spring-amqp/reference/amqp/message-converters.html) — doc
- [Spring AMQP Reference — Polling Consumer (receive/receiveAndConvert, receiveTimeout)](https://docs.spring.io/spring-amqp/reference/amqp/receiving-messages/polling-consumer.html) — doc
- [Spring Boot Reference — Messaging with AMQP (spring.rabbitmq.* properties, MessageConverter bean detection, @RabbitListener)](https://docs.spring.io/spring-boot/reference/messaging/amqp.html) — doc
