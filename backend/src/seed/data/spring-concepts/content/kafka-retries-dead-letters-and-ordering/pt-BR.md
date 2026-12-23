---
version: 1.0
updatedAt: 2026-12-23
title: "Erros no consumidor Kafka: novas tentativas, dead letter e ordem"
summary: "Por padrão, uma mensagem com erro segurou a partição por 5 segundos e depois foi descartada. E uma que não desserializava gerou 239.503 erros em cerca de 15 segundos. Como escolher entre esperar, separar e perder a ordem."
---
## Objective

Decidir o que acontece com uma mensagem que falha. Em uma fila, ela volta para o fim. No Kafka a partição é uma sequência: ou todo mundo atrás espera, ou a mensagem sai da fila e a ordem se perde.

## Use Cases

- Chegou uma mensagem inválida e o consumidor está preso nela desde então.
- O serviço de pagamento ficou 2 minutos fora, e ninguém sabe o que houve com as mensagens desse período.
- O "pago" foi tratado antes do "criado".

## Deep Dive

### O padrão descarta a mensagem

Um listener que sempre falha para a mensagem `ruim`, com a `boa` logo atrás na mesma partição, e nada configurado:

| Tempo | |
|---|---|
| 0,1 s a 4,6 s | `ruim`, **10 tentativas** |
| 5,2 s | `boa` é tratada |

O Spring tenta 10 vezes seguidas, escreve um `ERROR` no log e **segue em frente**. A mensagem não foi tratada e não fica guardada em lugar nenhum além do tópico original, até expirar. Se o banco ficou 10 segundos fora, todas as mensagens desse período são descartadas assim.

### Esperar, e depois separar

```java
@Bean
DefaultErrorHandler errorHandler(KafkaTemplate<?, ?> template) {
    var handler = new DefaultErrorHandler(
        new DeadLetterPublishingRecoverer(template), new FixedBackOff(1000, 3));
    handler.addNotRetryableExceptions(InvalidOrderException.class);
    return handler;
}
```

O Boot usa esse bean em todos os listeners. Depois das 4 tentativas, a mensagem vai para `orders-dlt` (o *dead letter topic*), com a origem e o erro nos cabeçalhos: tópico, partição, offset, exceção e stack trace.

Três detalhes:

- **A `boa` ainda esperou 3,8 s.** É de propósito: a ordem é mantida.
- **Nem todo erro merece outra tentativa.** Um pedido inválido continua inválido na quarta vez. Mande direto para a DLT com `addNotRetryableExceptions`.
- **A DLT precisa ter pelo menos tantas partições quanto o tópico original**, porque por padrão a mensagem vai para a partição de mesmo número.

O intervalo entre as tentativas tem que ficar bem abaixo do `max.poll.interval.ms` (5 min). Acima disso, o consumidor sai do grupo (veja `kafka-consumer-groups-offsets-and-rebalancing`).

### Sem segurar os outros

```java
@RetryableTopic(attempts = "4", backOff = @BackOff(delay = 1000))
@KafkaListener(topics = "orders")
void handle(OrderEvent event) { ... }

@DltHandler
void failed(OrderEvent event) { ... }
```

A mensagem que falhou vai para outro tópico, espera lá, e o principal continua. O preço apareceu no teste. O `pedido 7: criado` falhou duas vezes, por um problema passageiro, e o `pedido 7: pago` vinha logo atrás:

| Tempo | |
|---|---|
| 0,1 s | `pedido 7: criado` falha |
| 0,7 s | `pedido 7: pago` **é tratado** |
| 6,3 s | `pedido 7: criado` falha de novo |
| 7,3 s | `pedido 7: criado` é tratado |

O pagamento de um pedido que ainda não existia. Mesma chave, mesma partição, e a ordem se perdeu assim mesmo, porque o primeiro saiu da fila.

Note também os 6 s até a primeira nova tentativa, quando pedimos 1 s: o intervalo é um **mínimo**.

| | Mantém a ordem | Os outros esperam |
|---|---|---|
| `DefaultErrorHandler` | sim | sim |
| `@RetryableTopic` | **não** | não |

Use `@RetryableTopic` quando cada mensagem vale sozinha (enviar um e-mail, atualizar um índice de busca) ou quando o evento traz uma versão, e o consumidor sabe ignorar um antigo.

### A mensagem que nem dá para ler

Se o erro está na **desserialização**, ele acontece dentro do `poll`, antes do listener. O tratador de erros não recebe a mensagem, então não consegue pulá-la. Uma mensagem de texto em um tópico de inteiros, sem proteção:

> **239.503 erros** e 7,4 milhões de linhas de log em cerca de 15 segundos, sempre no mesmo offset.

O disco enche antes de alguém olhar o lag. A solução é envolver o desserializador:

```properties
spring.kafka.consumer.value-deserializer=org.springframework.kafka.support.serializer.ErrorHandlingDeserializer
spring.kafka.consumer.properties[spring.deserializer.value.delegate.class]=org.springframework.kafka.support.serializer.JacksonJsonDeserializer
spring.kafka.consumer.properties[spring.json.trusted.packages]=com.example.orders
```

Ele captura o erro e entrega ao tratador, que passa direto para a recuperação, sem tentar de novo. Com isso, a mensagem inválida foi separada e a seguinte foi tratada normalmente.

Para mandá-la para a DLT, lembre que o valor agora é um `byte[]`: o template usado ali precisa de um serializador que o aceite, como o `DelegatingByTypeSerializer`.

Trate isso como **obrigatório** em qualquer consumidor. Quem escreve no tópico são outros times, e basta uma mensagem.

### Quando tudo falha

Se o serviço externo caiu, mandar milhares de mensagens para a DLT só muda o problema de lugar. Nesse caso é melhor **parar de ler**: as mensagens estão seguras no Kafka, e o lag mostra a situação.

```java
// registry: KafkaListenerEndpointRegistry; "orders": o id do @KafkaListener
registry.getListenerContainer("orders").pause();
```

Retome quando o serviço voltar. Um circuit breaker pode fazer as duas chamadas.

### Alguém tem que olhar a DLT

Uma DLT que ninguém lê é o mesmo que descartar, com mais etapas. Decida três coisas no dia em que criá-la: um **alerta** para qualquer mensagem que chegar, um **jeito de reenviar** ao tópico original depois da correção, e uma **retenção** maior que as suas férias.

## Trade-offs

- **Segurar a partição ou perder a ordem** é uma decisão de negócio. Para o saldo de uma conta, segure. Para e-mails, separe.
- **Reenviar da DLT também quebra a ordem**: a mensagem chega depois das que vieram mais tarde. O tratamento precisa tolerar isso.
- **Repetir exige poder repetir.** Se o listener cobrou e depois falhou ao gravar, a segunda tentativa cobra de novo (veja `idempotent-endpoints-in-spring`).
- **O `@RetryableTopic` cria tópicos**: vários por listener, com consumidores próprios, e muitas empresas não deixam a aplicação criar tópicos.
- **Um meio-termo:** guarde em uma tabela as chaves que falharam, e mande para ela também os próximos eventos da mesma chave. Só o pedido com problema para. É mais código, e é você quem escreve.

## Documentation Links

- [Spring for Apache Kafka: Handling Exceptions](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html) - doc
- [Spring for Apache Kafka: Non-Blocking Retries](https://docs.spring.io/spring-kafka/reference/retrytopic.html) - doc
- [Spring for Apache Kafka: Serialization and Deserialization](https://docs.spring.io/spring-kafka/reference/kafka/serdes.html) - doc
