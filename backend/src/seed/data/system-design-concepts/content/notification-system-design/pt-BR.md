---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Sistema de Notificações"
description: "O provedor de SMS ficou lento, e o último e-mail levou 4,6 segundos em vez de 0,1. O projeto de um sistema de notificações: uma fila por canal, não mandar duas vezes, e não incomodar as pessoas."
difficulty: Intermediate
readingTime: 5
tags: [Mensageria, Escalabilidade, Tolerância a Falhas, Design de API]
prerequisites: ["Fundamentos de message brokers", "Protocolos de notificação push (APNs/FCM)"]
related:
  - {label: "Message Brokers: Queues vs. Log-Based Streaming", slug: message-brokers-queues-vs-logs}
  - {label: "Rate Limiting", slug: rate-limiting}
  - {label: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence", slug: scaling-real-time-messaging-ordering-and-fan-out}
---

## Visão Geral

Pus 100 e-mails e 100 SMS na mesma fila, com 10 trabalhadores. O provedor de SMS ficou lento: 500 ms por mensagem. O último **e-mail** saiu depois de **4,6 segundos**. Com uma fila para cada canal, depois de **0,1 segundo**.

O e-mail não tinha problema nenhum. Estava preso atrás dos SMS. Esta lição mostra o projeto de um sistema que envia por vários canais sem um prejudicar o outro.

## O Projeto

```mermaid
flowchart LR
    A["Seus serviços"] --> N["Notificações: quem, o quê, preferências"]
    N --> D[("Tabela de envios")]
    N --> Q1["Fila de e-mail"] --> W1["Trabalhadores"] --> P1["Provedor"]
    N --> Q2["Fila de SMS"] --> W2["Trabalhadores"] --> P2["Provedor"]
    N --> Q3["Fila de push"] --> W3["Trabalhadores"] --> P3["APNs e FCM"]
```

1. Um serviço diz **o que aconteceu** (`order_shipped`, usuário 7), e não o texto nem o canal.
2. O serviço de notificações olha as preferências, escolhe os canais e monta o texto.
3. Cada canal tem a própria fila e os próprios trabalhadores.

| O último e-mail saiu depois de | |
|---|---|
| Uma fila para tudo, 10 trabalhadores | 4.585 ms |
| Uma fila por canal, 5 trabalhadores cada | **110 ms** |

Separe também por **urgência**. Um código de login não pode esperar atrás de 1 milhão de promoções.

## Não Mande Duas Vezes

Filas entregam de novo quando algo falha. O usuário recebe dois "Pagamento aprovado" e liga para o suporte.

Dê um nome a cada envio, e deixe o banco recusar o segundo:

```sql
CREATE TABLE sent (
  event_id bigint,
  user_id  bigint,
  channel  text,
  PRIMARY KEY (event_id, user_id, channel)
);

INSERT INTO sent VALUES (1, 7, 'email')
ON CONFLICT DO NOTHING;
```

Com cinco pedidos iguais ao mesmo tempo, um foi enviado. Se o `INSERT` alterou zero linhas, pare ali.

Resta uma dúvida: o servidor pode cair depois de registrar e antes de enviar. Registre o estado (`pending`, `sent`) e tente de novo os `pending` antigos. Se o provedor aceita uma [chave de idempotência](idempotency), mande. Se não aceita, escolha: repetir ou perder. Para um código de login, repetir é melhor.

## Quando o Provedor Falha

| Resposta | O que fazer |
|---|---|
| Timeout, `429`, `5xx` | tentar de novo, com esperas crescentes: veja [Retentativas](retries-backoff-and-hedged-requests) |
| Endereço inexistente, aplicativo removido | **não** tentar, e apagar o endereço |
| Muitos erros seguidos | parar por um tempo, ou usar um segundo provedor |

Depois de algumas tentativas, ponha a mensagem em uma fila separada, para uma pessoa olhar.

Dê um prazo a cada mensagem. Um código de login de 10 minutos atrás não deve ser enviado.

"O provedor aceitou" não quer dizer "o usuário recebeu". O resultado real vem depois, por um webhook. Guarde-o.

## Não Incomode

Uma pessoa que desliga as notificações quase nunca liga de novo.

- **Preferências por assunto e canal**, conferidas na hora de **enviar**, e não de criar.
- **Limite por pessoa**: no máximo algumas por dia, menos para segurança e pagamento.
- **Agrupar**: "Ana e mais 12 pessoas curtiram", em vez de 13 mensagens.
- **Horário**: nada às 3 da manhã, no fuso do **usuário**.
- **Descadastro com um clique** nos e-mails promocionais. Gmail e Yahoo exigem de quem manda muito, e a lei de muitos países também.

## Segurança

Não coloque o código nem dados privados no texto do push: ele aparece na tela bloqueada. E não deixe ninguém disparar SMS sem limite: existe uma fraude que faz o seu sistema mandar milhares para números caros.

## Trade-offs

- **Uma fila por canal** isola as falhas, e há mais filas para acompanhar.
- **Tentar de novo** entrega mais, e pode repetir.
- **Para poucos e-mails por dia**, uma tabela e um trabalhador resolvem.

## Perguntas de Entrevista

- Por que um provedor lento atrasa os outros canais?
- Como evitar duas notificações iguais?
- Quais erros não devem ser tentados de novo?
- Por que conferir as preferências na hora de enviar?

## Referências

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Capítulo 10, "Design A Notification System"](https://bytebytego.com)
- [Documentação para Desenvolvedores Apple — Sending notification requests to APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns)
- [Google — Documentação do Firebase Cloud Messaging](https://firebase.google.com/docs/cloud-messaging)
- [Tyler Treat — You Cannot Have Exactly-Once Delivery](https://bravenewgeek.com/you-cannot-have-exactly-once-delivery/)
