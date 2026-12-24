---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando Amigos Próximos (Nearby Friends)"
description: "Com 10 milhões de pessoas conectadas, 14 milhões de avisos por segundo. Perguntando a cada 30 segundos, 333 mil leituras. A conta decide o projeto de amigos próximos, e a privacidade decide o que se guarda."
difficulty: Advanced
readingTime: 5
tags:
  - Geoespacial
  - Sistemas em Tempo Real
  - Mensageria
  - WebSockets
prerequisites:
  - "Designing a Proximity Service"
  - "Mensageria pub/sub"
related:
  - label: "Designing a Proximity Service"
    slug: proximity-service
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence"
    slug: scaling-real-time-messaging-ordering-and-fan-out
---

## Visão Geral

Um aplicativo mostra quais amigos estão perto, e atualiza enquanto eles andam. Lojas ficam paradas; pessoas não. A primeira ideia é avisar cada amigo a cada movimento.

Com 10 milhões de pessoas conectadas, uma posição a cada 30 segundos e 400 amigos, 10% deles conectados:

`10.000.000 / 30 x 40 = 13,3 milhões de avisos por segundo`

Esta lição mostra que perguntar de tempos em tempos faz o mesmo com **40 vezes menos** pedidos, e o que fazer antes de chegar a esse tamanho.

Fiz os testes com o PostgreSQL 18 e o Redis 8, com 20 conexões.

## Quanto Você Tem?

| Pessoas conectadas | Posições por segundo |
|---|---|
| 10 mil | 333 |
| 1 milhão | 33 mil |
| 10 milhões | 333 mil |

E quantas uma máquina aceitou:

| | Posições por segundo |
|---|---|
| PostgreSQL, sem índice espacial | 57 mil |
| PostgreSQL, com índice espacial | 59 mil |
| Redis, `SET` com validade | **175 mil** |

No PostgreSQL desliguei a espera pelo disco (`synchronous_commit = off`), já que perder a última posição não é um problema. Costuma-se dizer que o índice espacial torna essas escritas inviáveis. Neste teste curto, com 200 mil pessoas, ele não fez diferença.

Então, até cerca de 1 milhão de pessoas conectadas, um banco comum pode bastar.

## O Projeto

Você não precisa procurar "quem está perto". Você já sabe quem são os amigos. Basta olhar **onde está cada um**:

```mermaid
flowchart LR
    A["Celular da Ana"] -->|"posição a cada 30 s"| S["Servidor"]
    S -->|"SET loc:ana, vence em 10 min"| R[("Redis")]
    S -->|"MGET dos 40 amigos"| R
    S -->|"os que estão a até 5 km"| A
```

No mesmo pedido, Ana manda a posição dela e recebe a dos amigos. Ler 40 posições levou **0,1 ms**: continuam sendo 40 posições, mas em uma só ida. Não há índice espacial, conexão aberta nem fila.

A validade resolve os desconectados: quem não manda por 10 minutos some sozinho.

## Quando Avisar

Se a tela precisa se mover em tempo real, como uma entrega chegando, abra um WebSocket e publique em um canal **só enquanto alguém está olhando**. Acompanhar um entregador é um canal e uma ou duas pessoas vendo. É um problema diferente de 400 amigos.

## Gastar Menos

A melhor economia está no celular, e poupa bateria:

- **Não se moveu?** Não mande. O sistema operacional avisa de movimentos acima de uma distância que você escolhe.
- **Está longe de todos os amigos?** Mande a cada 5 minutos. Um amigo a 300 km não vai chegar em 30 segundos.
- **Aplicativo fechado?** Pare.

## Privacidade

Aqui um erro põe pessoas em perigo. É uma lista de requisitos, e não de melhorias:

- **Desligado por padrão**, e escolhido amigo por amigo.
- **Com prazo**: "compartilhar por 1 hora".
- **Confira na leitura.** Se a Ana removeu a Bia agora, a Bia não pode ver a próxima posição.
- **Dê a distância aproximada** ("cerca de 2 km"), e não as coordenadas. Com três distâncias exatas, qualquer um calcula o lugar no mapa. Arredonde a posição **antes** de calcular.
- **Não guarde o histórico** se o produto não precisa. O que não existe não vaza.

## Trade-offs

- **Perguntar a cada 30 segundos**: simples e leve, e até 30 segundos atrasado.
- **Avisar**: imediato, e o número de avisos se multiplica pelos amigos.
- **Posição só na memória**: rápida, e uma falha apaga tudo até o próximo envio. Aqui isso é aceitável.

## Perguntas de Entrevista

- Por que avisar cada amigo custa 40 vezes mais?
- Por que um índice espacial não é necessário aqui?
- Como um amigo desconectado sai da lista?
- Como descobrir o endereço de alguém só com distâncias?

## Referências

- [Alex Xu e Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Capítulo 2, "Nearby Friends"](https://bytebytego.com)
- [Documentação do Redis — Pub/Sub](https://redis.io/docs/latest/develop/pubsub/)
- [IETF, "RFC 6455 — The WebSocket Protocol"](https://datatracker.ietf.org/doc/html/rfc6455)
- [TechCrunch — "Facebook Launches Nearby Friends" (2014)](https://techcrunch.com/2014/04/17/facebook-nearby-friends/)
