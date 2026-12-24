---
version: 1.1
updatedAt: 2026-12-24
title: Design de um Sistema de Chat em Larga Escala (estilo Slack)
description: "A conexão caiu por alguns segundos e 100 de 300 mensagens sumiram. O projeto de um chat: WebSocket para ser rápido, o banco para não perder, e um número em cada mensagem para descobrir o que falta."
difficulty: Intermediate
readingTime: 6
tags:
  - Entrevistas de System Design
  - Sistemas em Tempo Real
  - WebSockets
  - Mensageria
  - Design de API
prerequisites:
  - Noções básicas de rede cliente-servidor
  - APIs REST
  - Noções básicas de bancos de dados relacionais vs. NoSQL
related:
  - label: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence"
    slug: scaling-real-time-messaging-ordering-and-fan-out
  - label: CAP Theorem
    slug: cap-theorem
  - label: Load Balancing Strategies
    slug: load-balancing-strategies
---

## Visão Geral

Mandei 300 mensagens pelo Pub/Sub do Redis para um cliente conectado. A conexão caiu entre a mensagem 100 e a 200. Ao voltar, ele recebeu as novas e nunca soube das **100 que perdeu**.

Um celular troca de rede, entra em um elevador, fecha o aplicativo. Em um chat, cair é normal. O projeto parte disso: a conexão serve para ser **rápido**, e o banco serve para **não perder**.

Fiz o teste com o Redis 8 e o Node.js 24.

## O Projeto

```mermaid
flowchart LR
    A["Ana"] <-->|"WebSocket"| G1["Servidor 1"]
    B["Bia"] <-->|"WebSocket"| G2["Servidor 2"]
    G1 --> D[("Mensagens")]
    G1 --> P["Redis: avisa os servidores"]
    P --> G2
    D --> N["Push, se desconectada"]
```

Enviar uma mensagem:

1. Ana envia, com um identificador criado **pelo celular**.
2. O servidor grava no banco, com o próximo número da conversa.
3. Responde a Ana: "gravada, número 58". Só agora aparece o primeiro sinal de confirmação.
4. Avisa o servidor onde a Bia está conectada.
5. Se a Bia não está conectada, manda um push.

Se a resposta do passo 3 se perde, o celular manda de novo. Como o identificador é o mesmo, o banco recusa a segunda.

## As Tabelas

```sql
CREATE TABLE message (
  chat_id   bigint,
  seq       bigint,
  client_id uuid NOT NULL,
  sender_id bigint NOT NULL,
  body      text NOT NULL,
  sent_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, seq),
  UNIQUE (chat_id, client_id)
);
```

A chave primária já deixa as mensagens de uma conversa juntas e em ordem. Para carregar o histórico: `WHERE chat_id = 7 AND seq < 1200 ORDER BY seq DESC LIMIT 50`.

## Voltar Depois de uma Queda

O celular guarda o último número de cada conversa. Ao reconectar, pergunta "o que veio depois do 100?".

| Conexão caída entre 100 e 200 | Recebidas, de 300 |
|---|---|
| Só Pub/Sub | **200** |
| Pedindo o que veio depois do último número | **300** |

O número também descobre um buraco com a conexão aberta: se chegou o 58 depois do 56, peça o 57.

Com isso, o canal rápido pode falhar à vontade. Ele é só um aviso.

## Por Que WebSocket

Com 100 mil pessoas perguntando a cada 3 segundos "há algo novo?", são **33 mil pedidos por segundo**, quase todos vazios. Com um WebSocket, só as mensagens viajam.

O preço é um servidor com **estado**: ele segura as conexões. Ao atualizar a versão, todas caem e voltam juntas. Feche aos poucos, e faça o celular esperar um tempo aleatório antes de voltar.

Se só o servidor envia, como em notificações, *Server-Sent Events* é mais simples.

## Coisas Pequenas Que Pesam

- **Digitando... e online**: não grave no banco. Podem se perder.
- **Lido até**: grave **um número** por pessoa e conversa, e não uma marca em cada mensagem.
- **Fotos e vídeos**: o celular manda direto ao [armazenamento](object-storage-and-direct-upload), e a mensagem leva só o endereço.
- **Vários aparelhos**: cada um tem o seu último número.
- **Permissão**: confira em cada mensagem que a pessoa pertence à conversa, e não só ao conectar.
- **Apagar**: marque como apagada, e mantenha o número. Um número faltando parece uma perda.

Grupos grandes e mais tráfego estão em [Ordenação e Fan-Out](scaling-real-time-messaging-ordering-and-fan-out).

## Comece Pequeno

Um servidor, um PostgreSQL e WebSocket aguentam milhares de pessoas. Com um segundo servidor, adicione o Redis para avisar entre eles. Troque de banco só quando as escritas não couberem mais.

## Trade-offs

- **Gravar antes de confirmar** custa alguns milissegundos, e nunca perde.
- **WebSocket** é imediato, e complica publicações e balanceamento.
- **Criptografia de ponta a ponta** protege as mensagens, e impede busca e moderação no servidor.

## Perguntas de Entrevista

- Por que só Pub/Sub não basta para um chat?
- Como o celular descobre que falta uma mensagem?
- Por que é o celular que cria o identificador da mensagem?
- Como gravar "lido até aqui" com pouco custo?

## Referências

- IETF, ["RFC 6455 — The WebSocket Protocol"](https://datatracker.ietf.org/doc/html/rfc6455)
- IGotAnOffer: Engineering, [System design mock interviews (YouTube)](https://www.youtube.com/@IGotAnOffer-Engineering)
- System Design Handbook, ["Slack System Design Interview: The Complete Guide"](https://www.systemdesignhandbook.com/guides/slack-system-design-interview/)
- MDN Web Docs, ["WebSockets API"](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API)
