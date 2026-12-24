---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando uma Fila de Mensagens Distribuída"
description: "Mandando mensagens uma por uma, o Kafka recebeu 16 mil por segundo. Em lotes de 128 KB, 1 milhão, na mesma máquina. O projeto de uma fila: um arquivo que só cresce, partições, cópias e a posição do consumidor."
difficulty: Advanced
readingTime: 5
tags:
  - Mensageria
  - Sistemas Distribuídos
  - Tolerância a Falhas
  - Consenso
prerequisites:
  - "Message Brokers: Queues vs. Log-Based Streaming"
  - Consensus and Coordination Services
related:
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: Consensus and Coordination Services
    slug: consensus-and-coordination-services
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
---

## Visão Geral

Mandei mensagens de 200 bytes para um Kafka 4.3, com um broker e uma partição, mudando só o tamanho do lote:

| Lote | Mensagens por segundo |
|---|---|
| Nenhum, uma por uma | 16.457 |
| Até 16 KB, esperando até 5 ms | 416.667 |
| Até 128 KB, esperando até 5 ms | **1.059.883** |

64 vezes mais, sem mudar a máquina. Esta lição mostra o projeto que permite isso. Para escolher entre os tipos de fila, veja [Filas e Logs](message-brokers-queues-vs-logs).

## Um Arquivo Que Só Cresce

A ideia central: uma partição é um arquivo. Uma mensagem nova vai para o fim. Nada é alterado no meio.

```mermaid
flowchart LR
    P["Produtor"] -->|"lote"| F["0 | 1 | 2 | 3 | 4 | 5 | 6"]
    F --> A["Consumidor A: lê a partir do 6"]
    F --> B["Consumidor B: lê a partir do 2"]
```

- **Gravar no fim** é o que um disco faz melhor.
- **Cada consumidor guarda só um número**: até onde leu. É o *offset*.
- **Ler não apaga.** Um consumidor lento não atrapalha os outros, e você pode voltar e reprocessar.
- **Apagar é barato**: o arquivo é dividido em pedaços, e os mais antigos vão embora inteiros depois de um prazo.

O lote percorre todo o caminho sem ser aberto: o produtor monta e comprime, o servidor grava como está, e o consumidor abre. São uma ida à rede e uma gravação para centenas de mensagens.

## Partições

Uma partição tem um limite, então um tópico tem várias. A mensagem vai para uma partição pela **chave**: todas as do pedido 42 vão para a mesma.

- **Só há ordem dentro de uma partição.**
- **Uma partição é lida por um consumidor do grupo.** Com 6 partições, o sétimo consumidor não faz nada.
- **Uma chave com mensagens demais** sobrecarrega uma partição.
- **Aumentar as partições** muda o destino das chaves, e a ordem das antigas se quebra por um tempo. Comece com alguma folga.

## Não Perder

Cada partição tem cópias em outros servidores, e uma é a líder. O produtor escolhe quando considerar "gravada":

| `acks` | Espera | Perde quando |
|---|---|---|
| `0` | nada | qualquer coisa falha |
| `1` | só a líder | a líder morre antes de copiar |
| `all` | todas as cópias em dia | todas elas se perdem |

`all` sozinho engana: se as outras cópias ficaram para trás, "todas" pode ser só a líder. Use 3 cópias com `min.insync.replicas=2`, e aí a gravação é recusada com uma só.

Meu teste usou `acks=all` com um **único** servidor, então não houve espera por cópias. Com três, o tempo por lote aumenta.

## O Consumidor

A ordem entre processar e registrar o offset decide o que acontece em uma falha:

- **Registrar antes**: uma falha perde mensagens.
- **Registrar depois**: uma falha repete mensagens. É o mais usado.

Então o consumidor precisa aceitar repetições: veja [Idempotência](idempotency) e [Exatamente uma Vez](stream-joins-and-exactly-once).

Uma mensagem que sempre falha para a partição atrás dela. Depois de algumas tentativas, mande para outra fila e continue.

Acompanhe o **atraso** (*lag*): quantas mensagens o consumidor está para trás. Se só cresce, faltam consumidores.

## Você Precisa de Uma?

Para alguns milhares de tarefas por segundo, uma tabela no PostgreSQL com `FOR UPDATE SKIP LOCKED` funciona muito bem, e a tarefa entra na mesma transação que os dados. Vá para o Kafka quando houver vários consumidores independentes, reprocessamento ou muito mais tráfego.

## Trade-offs

- **Lotes maiores**: muito mais mensagens, e alguns milissegundos de espera.
- **Mais partições**: mais consumidores em paralelo, e mais arquivos e menos ordem.
- **Mais cópias**: mais segurança, e mais disco e rede.

## Perguntas de Entrevista

- Por que o lote muda tanto o resultado?
- Por que um consumidor lento não atrapalha os outros?
- Quando `acks=all` ainda pode perder uma mensagem?
- O que limita o número de consumidores trabalhando?

## Referências

- [Alex Xu e Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Capítulo 4, "Distributed Message Queue"](https://bytebytego.com)
- [Jay Kreps, Neha Narkhede, e Jun Rao, "Kafka: a Distributed Messaging System for Log Processing" (LinkedIn, NetDB 2011)](https://notes.stephenholiday.com/Kafka.pdf)
- [Apache Kafka Documentation — Design (persistence, batching, push vs. pull, replication, delivery semantics)](https://kafka.apache.org/documentation/#design)
- [Confluent Engineering — "Hands-Free Kafka Replication: A Lesson in Operational Simplicity"](https://www.confluent.io/blog/hands-free-kafka-replication-a-lesson-in-operational-simplicity/)
