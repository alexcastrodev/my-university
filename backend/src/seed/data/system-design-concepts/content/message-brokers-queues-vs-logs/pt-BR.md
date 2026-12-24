---
version: 1.1
updatedAt: 2026-12-24
title: "Message Brokers: Filas vs. Streaming Baseado em Log"
description: "Uma fila apaga a mensagem depois da entrega, e um log a guarda. No teste, uma mensagem ruim parou 89 boas, e um jeito comum de devolvê-la ao RabbitMQ repetiu 6.474 vezes em 3 segundos. Como escolher e o que configurar."
difficulty: Intermediate
readingTime: 7
tags:
  - Sistemas Distribuídos
  - Streaming
  - Arquitetura Orientada a Eventos
  - Mensageria
prerequisites:
  - Fundamentos de filas de mensagens / brokers
  - Fundamentos de replicação de banco de dados
related:
  - label: Change Data Capture (CDC)
    slug: change-data-capture
  - label: The Transactional Outbox Pattern
    slug: outbox-pattern
  - Log Compaction
  - Event Sourcing
---

## Visão Geral

Uma mensagem com dado inválido entrou no meio de 99 boas. No Kafka, 10 foram processadas e as outras 89 ficaram esperando atrás dela. No RabbitMQ, o mesmo: a mensagem ruim voltou para a fila milhares de vezes por segundo. Esta lição compara os dois modelos e mostra como sair dessa situação.

Um broker guarda mensagens entre quem envia e quem recebe. Existem dois modelos:

- **Fila** (RabbitMQ, SQS): a mensagem é apagada depois que alguém a processa.
- **Log** (Kafka): a mensagem fica, e cada leitor guarda a posição em que parou.

Fiz os testes com o Kafka 4.3.1 e o RabbitMQ 4.4.2.

## A Diferença na Prática

```mermaid
flowchart LR
    P["Produtor"] --> L["Log: 1, 2, 3, 4, 5"]
    L -->|"no 5"| A["Cobrança"]
    L -->|"no 2"| B["Relatórios"]
    P --> Q["Fila"]
    Q -->|"apaga depois"| W["Trabalhador"]
```

Mandei 300 mensagens e só depois criei um leitor novo:

| | Mensagens antigas que ele recebeu |
|---|---|
| Grupo novo no Kafka | 300 |
| Fila nova no RabbitMQ | 0 |

Com um log, você pode corrigir um defeito e processar ontem de novo. Com uma fila, o que foi processado não existe mais.

## Ordem

| Teste com 300 mensagens, 3 consumidores | Chegaram fora de ordem |
|---|---|
| Kafka, sem chave | 180 |
| Kafka, todas com a mesma chave | 0 |
| RabbitMQ, uma fila | 60 |

O Kafka divide um tópico em **partições**, e só garante a ordem dentro de cada uma. Mensagens com a mesma chave vão para a mesma partição. Use como chave o que precisa de ordem, como o número do pedido.

O número de partições também é o limite de consumidores. Com 3 partições e 5 consumidores no mesmo grupo, **2 não receberam nada**.

## A Mensagem Ruim

Um erro de rede passa se você tentar de novo. Um dado inválido não. Sem limite, a mensagem ruim volta para sempre.

**No Kafka**, seu código decide: depois de algumas tentativas, grave a mensagem em outro tópico e siga. Frameworks como o Spring Kafka fazem isso.

**No RabbitMQ**, as filas quorum têm um limite de entregas. Mas a forma de devolver a mensagem importa. Configurei um limite de 3 e uma fila para mensagens mortas:

| Como o consumidor devolveu | Tentativas em 3 s | Foi para as mortas |
|---|---|---|
| `nack` com `requeue=true` | **6.474** | não |
| `reject` com `requeue=true` | 4 | sim |
| Fechou o canal, ou a conexão caiu | 4 | sim |
| `nack` com `requeue=false` | 1 | sim |

Desde a versão 4.3, `nack` com devolução não conta para o limite. Um código que funcionava na 4.2 pode entrar em um ciclo sem fim depois da atualização. Use `reject`, ou `requeue=false` quando você sabe que não vai funcionar.

**Configure sempre a fila de mensagens mortas.** O limite padrão é 20. Sem essa fila, a mensagem foi **apagada** depois de 21 tentativas, sem nenhum aviso.

## Qual Escolher

| Você precisa | Use |
|---|---|
| Distribuir tarefas: mandar e-mail, redimensionar imagem | fila |
| Sistemas diferentes lendo os mesmos eventos | log |
| Ler o passado de novo | log |
| Tarefas com durações muito diferentes | fila: uma lenta não segura as outras |
| Ordem por cliente ou por pedido | log, com chave |

Se você já tem PostgreSQL e poucas mensagens, uma tabela com `FOR UPDATE SKIP LOCKED` pode bastar.

## Trade-offs

- **Os dois podem entregar duas vezes.** O consumidor precisa ser [idempotente](idempotency).
- **O log ocupa disco** por todo o tempo de retenção.
- **No Kafka, mudar o número de partições muda a partição das chaves**, e quebra a ordem naquele momento.
- **Uma fila que só cresce** significa que os consumidores não dão conta. Acompanhe o tamanho dela, ou o atraso do grupo no Kafka.

## Perguntas de Entrevista

- O que acontece com 5 consumidores em um grupo e 3 partições?
- Como você garante a ordem dos eventos de um cliente no Kafka?
- Por que uma mensagem com dado inválido pode parar todas as outras?
- Por que configurar uma fila de mensagens mortas, mesmo com limite de entregas?

## Referências

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2ª Edição](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Capítulo 12, "Stream Processing," seção "Transmitting Event Streams"
- [Documentação do Apache Kafka — Introduction and Design](https://kafka.apache.org/documentation/#introduction)
- [Confluent — KRaft: Apache Kafka Without ZooKeeper](https://developer.confluent.io/learn/kraft/)
- [AWS: Kinesis Data Streams FAQ (How does it differ from Amazon SQS?)](https://aws.amazon.com/kinesis/data-streams/faqs/)
