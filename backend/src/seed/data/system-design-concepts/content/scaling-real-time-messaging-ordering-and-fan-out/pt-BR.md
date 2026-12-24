---
version: 1.1
updatedAt: 2026-12-24
title: "Escalando Mensageria em Tempo Real: Ordenação, Fan-out, e Presença"
description: "Com um celular 300 ms atrasado, a resposta apareceu antes da pergunta nos 5.000 pares. Como numerar as mensagens de uma conversa, dividir a carga sem perder a ordem, e entregar a grupos muito grandes."
difficulty: Advanced
readingTime: 5
tags:
  - Entrevistas de System Design
  - Sistemas em Tempo Real
  - Escalabilidade
  - Ordenação de Mensagens
  - Pub/Sub
prerequisites:
  - label: Designing a Large-Scale Chat System (Slack-like)
    slug: designing-a-large-scale-chat-system
  - Fundamentos de WebSockets
  - Fundamentos de particionamento Kafka
related:
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: Change Data Capture (CDC)
    slug: change-data-capture
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: Caching Strategies and CDNs
    slug: caching-strategies-and-cdns
  - label: Read/Write Splitting and CQRS-Lite
    slug: read-write-splitting-and-cqrs-lite
---

## Visão Geral

Ana pergunta e Bia responde 200 ms depois. O relógio do celular da Bia está 300 ms atrasado. Ordenando pela hora do celular, a resposta apareceu **antes da pergunta** em todos os 5.000 pares da minha simulação.

Esta lição continua o [projeto do chat](designing-a-large-scale-chat-system) com os dois problemas de crescer: manter a ordem e entregar a muita gente.

Fiz o teste de banco com o PostgreSQL 18.

## A Ordem: Um Número por Conversa

A hora não serve para ordenar: veja [Relógios Lógicos](logical-clocks-and-ordered-ids). Numere no servidor:

```sql
WITH c AS (
  UPDATE chat SET last_seq = last_seq + 1
  WHERE id = 1
  RETURNING last_seq
)
INSERT INTO message (chat_id, seq, client_id, sender_id, body)
SELECT 1, last_seq, $1, $2, $3 FROM c
RETURNING seq;
```

Com 20 conexões escrevendo ao mesmo tempo na **mesma** conversa, 2.000 mensagens receberam os números de 1 a 2.000, sem buraco e sem repetição, em 377 ms.

Isso dá cerca de 5.000 mensagens por segundo em uma conversa. Nenhum grupo de pessoas escreve tanto. E conversas diferentes não esperam uma pela outra.

Você não precisa de ordem entre conversas **diferentes**. É isso que permite dividir a carga.

## Dividir Sem Perder a Ordem

Use a conversa como chave: da partição no Kafka, do shard no banco.

```mermaid
flowchart LR
    M1["chat 7: 1, 2, 3"] --> P1["Partição A"] --> W1["Trabalhador 1"]
    M2["chat 9: 1, 2"] --> P2["Partição B"] --> W2["Trabalhador 2"]
```

Todas as mensagens de uma conversa passam pelo mesmo lugar, em ordem. Dois cuidados:

- **Não processe uma partição em paralelo** dentro do trabalhador, ou a ordem se perde ali.
- **Aumentar o número de partições muda o destino** das chaves. Por algum tempo, mensagens da mesma conversa ficam em dois lugares. O número `seq` protege a tela disso.

## Entregar

Primeiro, saiba onde cada pessoa está conectada: uma tabela no Redis, `user:7 -> servidor 2`, com um prazo renovado pela conexão.

| Grupo | Como entregar |
|---|---|
| Duas pessoas ou um grupo pequeno | mandar ao servidor de cada um |
| Milhares de pessoas | cada **servidor** assina o grupo uma vez, e repassa aos seus |
| Milhões, como uma transmissão ao vivo | mandar amostras, ou deixar a tela pedir a cada poucos segundos |

A segunda reduz muito: um grupo com 50 mil pessoas conectadas em 20 servidores precisa de 20 envios entre servidores, e não de 50 mil.

**Não grave uma cópia por pessoa.** A mensagem é gravada uma vez, e cada membro guarda só o número até onde leu. As não lidas são uma subtração: `last_seq - read_seq`.

## Clientes Lentos

Um celular com rede ruim recebe devagar, e as mensagens se acumulam na memória do **servidor**. Algumas centenas deles podem derrubá-lo.

Ponha um limite na fila de cada conexão. Quando passar, feche. O celular reconecta e pede o que falta pelo número: nada se perde.

Em grupos muito ativos, junte as mensagens de cada 100 ms em um envio só.

## Quando um Servidor Cai

50 mil celulares tentam voltar no mesmo segundo, e derrubam o próximo. O celular deve esperar um tempo aleatório e crescente: veja [Retentativas](retries-backoff-and-hedged-requests).

## Trade-offs

- **Número por conversa**: simples e certo, e uma linha que todos daquela conversa alteram.
- **Partição por conversa**: mantém a ordem, e uma conversa gigante não se divide.
- **Juntar envios** economiza muito, e acrescenta até 100 ms.

## Perguntas de Entrevista

- Por que a hora do celular não serve para ordenar mensagens?
- Por que a ordem só precisa existir dentro de uma conversa?
- Como entregar a um grupo de 50 mil pessoas?
- O que fazer com um cliente que recebe devagar?

## Referências

- Apache Kafka Documentation, ["Topics, Partitions, and Ordering Guarantees"](https://kafka.apache.org/documentation/#intro_topics)
- Redis Documentation, ["Pub/Sub"](https://redis.io/docs/latest/develop/interact/pubsub/)
- Debezium Documentation, ["Change Data Capture Tutorial"](https://debezium.io/documentation/reference/stable/tutorial.html)
- Discord Engineering, ["How Discord Stores Billions of Messages"](https://discord.com/blog/how-discord-stores-billions-of-messages)
- IGotAnOffer: Engineering, [System design mock interviews (YouTube)](https://www.youtube.com/@IGotAnOffer-Engineering)
