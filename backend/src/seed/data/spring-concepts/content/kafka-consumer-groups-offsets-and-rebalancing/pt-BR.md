---
version: 1.0
updatedAt: 2026-12-23
title: "Grupos de consumidores no Kafka: offsets e rebalanceamento"
summary: "200 mensagens foram processadas 1.098 vezes e o lag continuou em 200. O que um grupo divide, quando confirmar o offset, e quem para de ler quando uma instância nova entra."
---
## Objective

Entender o que acontece entre "a mensagem está no tópico" e "a mensagem foi tratada": como um grupo divide as partições, o que o offset confirmado garante, e por que um consumidor apenas lento pode acabar processando as mesmas mensagens para sempre.

## Use Cases

- O lag cresce, embora todas as instâncias estejam ocupadas.
- Depois de cada deploy, algumas mensagens são tratadas duas vezes, ou umas poucas somem.
- Dobrar os pods não mudou nada.

## Deep Dive

### O que um grupo divide

Cada partição vai para **um** consumidor do grupo. Com 6 partições, a sétima instância fica parada. Dois grupos não competem: cada um tem a sua posição e lê tudo.

Essa posição é o **offset**: o número da próxima mensagem a ler, um por partição e grupo, guardado no próprio Kafka. O artigo que apresentou o Kafka explica a escolha: o broker não acompanha o que cada consumidor leu, então continua simples, e voltar para ler de novo é só pedir um offset mais antigo.

```java
@KafkaListener(topics = "orders", groupId = "billing", concurrency = "3")
void handle(Order order) { ... }
```

`concurrency = "3"` cria três consumidores nesta instância. Com duas instâncias são seis, e esse é o limite para 6 partições.

### Mensagens sem chave não se alternam

Dez mil mensagens enviadas sem chave, em sequência, para um tópico de 6 partições:

| | |
|---|---|
| Primeiras 12 mensagens | todas na partição 4 |
| Trocas de partição | **2** |
| Partições usadas | 2 de 6 |

O produtor enche um lote para uma partição antes de passar para outra, porque lotes maiores custam menos. Com o tempo isso se equilibra, mas não conte com "uma para cada".

Com chave, a partição vem do hash dela, e as mensagens de um pedido ficam em ordem. Até alguém aumentar as partições: de 6 para 12, **493 de 1.000 chaves** mudaram de partição. As mensagens antigas ficam onde estavam, então por um tempo o mesmo pedido existe em dois lugares. Crie o tópico já com folga.

### Confirmar antes ou depois

Um consumidor lendo 1.000 mensagens, derrubado 3 vezes no meio de um lote:

| Quando confirma | Tratadas | Perdidas | Repetidas |
|---|---|---|---|
| antes de processar | 847 | **153** | 0 |
| depois de processar | 1.147 | 0 | **147** |

Não existe uma terceira linha. Perder é quase sempre pior, então confirme depois, e faça o tratamento poder ser repetido sem estrago (veja `idempotent-endpoints-in-spring`).

É o que o Spring faz por padrão: o contêiner do listener desliga a confirmação automática do cliente e confirma quando o lote de cada `poll` foi tratado.

### Lento é tratado como morto

O consumidor tem dois prazos:

- **`session.timeout.ms`** (45 s): sem heartbeat por esse tempo, o processo morreu. O heartbeat vem de uma thread separada.
- **`max.poll.interval.ms`** (5 min): o tempo máximo entre duas chamadas a `poll`. Se passar, o consumidor sai do grupo mesmo estando vivo.

O segundo cria a pior armadilha do Kafka. Dois consumidores, 200 mensagens de 50 ms cada, e um limite de 3 s. Cada `poll` trazia cerca de 100 mensagens, 5 s de trabalho. Depois de 30 s:

| | |
|---|---|
| Mensagens tratadas | **1.098** |
| Mensagens diferentes | 200 |
| Confirmações recusadas | 4 |
| Lag | **200** |

Todo mundo trabalha, ninguém avança. O consumidor é retirado no meio do lote, a confirmação dele é recusada, e o próximo começa o mesmo lote do início.

A conta a fazer é `max.poll.records` × o **pior** tempo de uma mensagem. Com o padrão de 500 e 5 minutos, sobram 600 ms para cada uma. Uma chamada a um serviço externo que leva 1 s já estoura.

```properties
spring.kafka.consumer.max-poll-records=50
```

Reduza o lote primeiro. Aumentar o prazo também resolve, mas aí um consumidor que travou de verdade demora mais para ser percebido.

### Quem para quando uma instância entra

Quando alguém entra ou sai, as partições são divididas de novo. Um quarto consumidor entrando em um grupo de 3, com 12 partições, enquanto **um dos três levava 3 s por lote**. A maior pausa nas partições dos dois consumidores rápidos:

| Protocolo | Partições que pararam | Maior pausa |
|---|---|---|
| `RangeAssignor` (clássico) | **8 de 8** | 2,0 s |
| `CooperativeStickyAssignor` | 2 de 8 | 6,0 s |
| `group.protocol=consumer` | 2 de 8 | 1,2 s |

- **Clássico:** todos largam tudo e esperam o mais lento. Um consumidor lento para o grupo inteiro.
- **Cooperativo:** só param as partições que mudam de dono, mas são duas rodadas, e cada uma espera o consumidor lento.
- **`consumer`** (KIP-848, pronto desde o Kafka 4.0): o broker faz a divisão e fala com cada consumidor separadamente. Ninguém espera ninguém.

Com todos os consumidores rápidos, o resultado foi outro: o clássico não passou de 22 ms, e o protocolo novo deixou as partições que mudaram de dono sem leitura por 4 a 5 s, porque a novidade chega com o heartbeat, que por padrão é a cada 5 s. Para a maioria dos sistemas, o que importa é não parar os outros.

```properties
spring.kafka.consumer.properties[group.protocol]=consumer
```

Em um deploy que troca os pods um a um, cada saída e cada entrada é uma divisão. Com um `group.instance.id` fixo por pod, o que volta antes do `session.timeout.ms` recebe as mesmas partições e ninguém mais percebe.

### O que acompanhar

O **lag** é quantas mensagens faltam para chegar ao fim. O número sozinho diz pouco: 10.000 pode ser um segundo ou uma hora. Veja se ele **cresce**, e converta para tempo.

```bash
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group billing
```

Olhe por partição. Uma com lag alto e as outras em zero é uma chave muito usada ou uma mensagem travada, e mais instâncias não vão ajudar.

## Trade-offs

- **Mais partições** permitem mais consumidores, mas custam arquivos e memória no broker, e deixam cada divisão mais demorada.
- **`auto.offset.reset`** decide onde um grupo **novo** começa: `latest`, o padrão, ignora o que já está lá. A mesma regra vale para um grupo que ficou parado tanto tempo que o offset expirou.
- **Passar a mensagem para outra thread** e voltar rápido evita o prazo, mas a confirmação deixa de dizer que o trabalho foi feito. Se o processo morrer, essas mensagens se perdem.
- **Se a ordem não importa e cada mensagem é lenta**, uma fila é mais simples: mais workers, sem o limite das partições (veja `spring-rabbitmq-messaging`).
- **Os números daqui** são de um único broker em uma máquina. O que vale é a proporção, não os milissegundos exatos.

## Documentation Links

- [Kreps, Narkhede and Rao: Kafka, a Distributed Messaging System for Log Processing (NetDB 2011)](https://www.microsoft.com/en-us/research/wp-content/uploads/2017/09/Kafka.pdf) - doc
- [Apache Kafka Documentation](https://kafka.apache.org/documentation/) - doc
- [KIP-848: The Next Generation of the Consumer Rebalance Protocol](https://cwiki.apache.org/confluence/display/KAFKA/KIP-848%3A+The+Next+Generation+of+the+Consumer+Rebalance+Protocol) - doc
