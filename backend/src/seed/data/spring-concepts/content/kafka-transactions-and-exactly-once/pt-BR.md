---
version: 1.0
updatedAt: 2026-12-23
title: "Transações no Kafka e o "exatamente uma vez""
summary: "O listener enviou 3 vezes e só 1 mensagem ficou visível. O que a transação do Kafka garante, por que não inclui o seu banco, e o consumidor que ficou 15 segundos parado pela transação de outro."
---
## Objective

Entender o que "exatamente uma vez" quer dizer no Kafka: ler uma mensagem, escrever o resultado em outro tópico e confirmar o offset ou acontecem **juntos**, ou não acontecem. E, principalmente, o que fica de fora dessa promessa.

## Use Cases

- Um serviço que lê `orders` e publica `invoices`, e não pode publicar a mesma duas vezes.
- Duas mensagens que só fazem sentido juntas: o débito e o crédito.
- Decidir se transações resolvem as suas duplicatas. Normalmente, não.

## Deep Dive

### O problema

Um programa que copia 1.000 mensagens de um tópico para outro, confirmando o offset depois de enviar, e derrubado duas vezes no meio de um lote:

| | No destino | Diferentes |
|---|---|---|
| sem transação | **1.100** | 1.000 |
| com transação | **1.000** | 1.000 |

Sem ela, o lote já tinha sido enviado quando o processo morreu, e o offset não. Ao voltar, ele leu e enviou de novo.

### Como funciona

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

O truque está em `sendOffsetsToTransaction`: o offset também é uma mensagem, em um tópico interno, então pode fazer parte da mesma transação.

O `transactional.id` identifica o produtor entre reinícios. Quando um novo começa com o mesmo id, o broker recusa o antigo. E o `groupMetadata()` diz ao broker em qual divisão do grupo este consumidor recebeu as partições: uma instância que congelou, perdeu as partições e voltou tem a transação recusada.

### As mensagens estão lá, só não aparecem

Uma transação abortada não apaga nada. As mensagens ficam no log, marcadas. Quem decide se vai vê-las é o **consumidor**:

| `isolation.level` | O que leu |
|---|---|
| `read_uncommitted` (**padrão**) | débito 100, crédito 100, **débito 50** |
| `read_committed` | débito 100, crédito 100 |

O débito de 50 era de uma transação abortada. Se o produtor usa transações e o consumidor não muda essa configuração, a garantia inteira não vale nada. Na cópia acima, quem leu com o padrão continuou vendo 1.100.

### No Spring

```properties
spring.kafka.producer.transaction-id-prefix=billing-${HOSTNAME}-
spring.kafka.consumer.isolation-level=read_committed
```

O prefixo tem que ser **diferente em cada instância**. Com ele, o Boot faz o contêiner do listener abrir uma transação antes de chamar o seu método, e incluir os offsets nela:

```java
@KafkaListener(topics = "orders", groupId = "billing")
void handle(Order order) {
    template.send("invoices", order.id(), invoiceFor(order));
    check(order);   // se lançar exceção, o envio não vale
}
```

Um listener que enviou e depois falhou, duas vezes, e passou na terceira tentativa: no tópico havia 3 mensagens, e quem usava `read_committed` viu **1**.

Um efeito colateral: a partir daí, `template.send` fora de uma transação lança `No transaction is in process`. Use `template.executeInTransaction(...)` ou `@Transactional`.

### O seu banco não está na transação

```java
@Transactional
@KafkaListener(topics = "orders")
void handle(Order order) {
    repository.save(order);          // PostgreSQL
    template.send("invoices", ...);  // Kafka
}
```

São **duas** transações, confirmadas uma depois da outra. Se o processo morrer entre elas, uma aconteceu e a outra não. O mesmo vale para enviar um e-mail ou cobrar um cartão: a transação do Kafka não desfaz nada disso.

Para o banco, há duas saídas:

- **Para gravar no banco e publicar:** guarde a mensagem em uma tabela, na mesma transação do banco, e publique depois (veja `outbox-pattern`).
- **Para consumir e gravar no banco:** guarde o id da mensagem junto com os dados, com uma restrição de unicidade. Na segunda vez que ela chegar, o insert não faz nada.

```sql
INSERT INTO processed_message (id) VALUES (?) ON CONFLICT DO NOTHING;
-- 0 linhas: já foi tratada, saia sem fazer o resto
```

A segunda resolve a maioria dos casos, não precisa de transação do Kafka, e ainda cobre a mensagem que o **produtor** enviou duas vezes.

### O custo

Mensagens de 200 bytes, um broker, três medições de cada:

| Mensagens por transação | Mensagens por segundo |
|---|---|
| sem transação | 604.000 a 1.038.000 |
| 1.000 | 258.000 a 465.000 |
| 100 | 78.000 a 107.000 |
| 10 | 6.800 a 10.200 |
| 1 | **510 a 1.080** |

O que custa é a confirmação, não a mensagem. No Spring há uma transação por lote do `poll` quando o listener é de lote, e uma **por mensagem** quando não é.

### Uma transação esquecida para todo mundo

Um consumidor `read_committed` só avança até o início da transação aberta mais antiga. Um produtor abriu uma, enviou uma mensagem e travou. Outro produtor, sem nenhuma relação com ele, escreveu na mesma partição logo depois. Essa segunda mensagem só foi entregue **15 s** mais tarde, com `transaction.timeout.ms` em 10 s: o broker só procura transações vencidas de tempos em tempos.

O padrão é 60 s. Não faça uma chamada lenta com a transação aberta.

## Trade-offs

- **"Exatamente uma vez" fala do resultado no Kafka.** O seu método pode rodar várias vezes. Tudo o que ele faz fora do Kafka também se repete.
- **Vale a pena de Kafka para Kafka**: transformações, agregações. O Kafka Streams faz tudo isso com `processing.guarantee=exactly_once_v2`.
- **Do Kafka para um banco, um id de mensagem com restrição de unicidade** é mais simples, mais barato e cobre mais casos.
- **A latência sobe**: quem lê com `read_committed` só vê a mensagem depois da confirmação. Transações grandes dão vazão e atrasam a entrega.
- **O produtor já é idempotente por padrão** desde o Kafka 3.0: as novas tentativas de rede dele não duplicam. Isso não cobre o seu código chamando `send` duas vezes.

## Documentation Links

- [KIP-98: Exactly Once Delivery and Transactional Messaging](https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging) - doc
- [Spring for Apache Kafka: Exactly Once Semantics](https://docs.spring.io/spring-kafka/reference/kafka/exactly-once.html) - doc
- [Spring for Apache Kafka: Transactions](https://docs.spring.io/spring-kafka/reference/kafka/transactions.html) - doc
