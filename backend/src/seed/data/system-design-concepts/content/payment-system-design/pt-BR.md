---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Sistema de Pagamentos"
description: "Com 2% das respostas perdidas, tentar de novo cobrou 210 clientes duas vezes, em 10 mil pagamentos. Com uma chave de idempotência, nenhum. Os estados de um pagamento, o webhook e a conferência diária com o provedor."
difficulty: Advanced
readingTime: 6
tags:
  - Consistência de Dados
  - Transações ACID
  - Sistemas Distribuídos
  - Tolerância a Falhas
  - Idempotência
prerequisites:
  - "Transactions, ACID, and Isolation Levels"
  - "The Transactional Outbox Pattern"
related:
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Designing a Digital Wallet"
    slug: digital-wallet-design
---

## Visão Geral

Você pede ao provedor que cobre um cartão e a resposta não chega. Cobrou ou não? Simulei 10.000 pagamentos em que 2% das respostas se perdiam **depois** da cobrança. Tentar de novo sem cuidado fez **10.210 cobranças**. Com uma chave de idempotência, 10.000.

O tráfego de um sistema de pagamentos costuma ser pequeno: 1 milhão por dia são 12 por segundo. A dificuldade é acertar quando algo falha no meio.

## O Projeto

```mermaid
sequenceDiagram
    participant C as Cliente
    participant S as Seu servidor
    participant P as Provedor
    C->>S: Pagar o pedido 42
    S->>S: Grava o pagamento como created
    S->>P: Cobrar, com a chave pay_42
    P--xS: A resposta se perde
    S->>P: Cobrar, com a mesma chave
    P->>S: A mesma resposta da primeira vez
    P->>S: Webhook: pagamento confirmado
```

**Você não vê o cartão.** A página do provedor recolhe o número e entrega a você um código (*token*). Guardar números de cartão traz as regras do PCI DSS, e um vazamento que acaba com empresas.

## Três Regras

**1. Grave antes de cobrar.** Se o servidor cair depois da cobrança, precisa haver um registro dizendo que algo tinha começado.

```sql
CREATE TABLE payment (
  id              uuid PRIMARY KEY,
  order_id        bigint NOT NULL UNIQUE,
  amount_cents    bigint NOT NULL CHECK (amount_cents > 0),
  currency        char(3) NOT NULL,
  status          text NOT NULL DEFAULT 'created',
  provider_ref    text UNIQUE
);
```

O `UNIQUE` no pedido impede dois pagamentos da mesma compra, mesmo com dois cliques ao mesmo tempo.

**2. Use a mesma chave ao tentar de novo.** Ela é criada junto com o pagamento, e não a cada tentativa. Veja [Idempotência](idempotency).

**3. "Não sei" é um estado.** Um timeout não é uma recusa. Se você mostrar "pagamento recusado", o cliente paga com outro cartão e paga duas vezes.

| Estado | Quer dizer | Próximo passo |
|---|---|---|
| `created` | registrado, não enviado | enviar |
| `processing` | enviado, sem resposta certa | perguntar ao provedor, ou esperar o webhook |
| `succeeded` | cobrado | entregar o pedido |
| `failed` | recusado com certeza | deixar o cliente tentar de novo |

A mudança só anda para a frente. Um webhook antigo dizendo `processing` não pode desfazer um `succeeded`:

`UPDATE payment SET status = 'succeeded' WHERE id = $1 AND status IN ('created', 'processing')`

## O Webhook

O provedor chama o seu endereço quando algo muda. Quatro cuidados:

- **Confira a assinatura.** Sem isso, qualquer um confirma o próprio pagamento.
- **Ele chega mais de uma vez** e fora de ordem.
- **Responda rápido** e processe depois, por uma fila.
- **Ele pode não chegar.** A cada poucos minutos, pergunte pelos pagamentos que estão em `processing` há muito tempo.

Nunca confirme um pedido porque o navegador voltou para a página de "obrigado": o endereço pode ser digitado à mão.

## Confira Todo Dia

O provedor manda um arquivo com tudo o que cobrou. Compare com a sua tabela:

| Diferença | O que provavelmente aconteceu |
|---|---|
| No provedor, e não em você | a resposta se perdeu, e ninguém perguntou de novo |
| Em você, e não no provedor | confirmado sem conferir |
| Valores diferentes | arredondamento, moeda, reembolso parcial |

Essa conferência (*reconciliação*) acha os erros que todas as regras anteriores deixaram passar. Ela não é opcional.

## Dinheiro em Código

Guarde **inteiros em centavos**, e a moeda ao lado. Com números decimais, `0.1 + 0.2` dá `0.30000000000000004`. E há moedas sem centavos, como o iene, e com três casas, como o dinar do Kuwait.

Um reembolso é um registro **novo**, e não apaga o pagamento. A contabilidade está em [Carteira Digital](digital-wallet-design).

## Trade-offs

- **Um provedor**: simples, e a falha dele é a sua.
- **Dois provedores**: mais aprovações e mais disponibilidade, e o dobro de conferências. Não tente o segundo enquanto o primeiro está em dúvida.
- **Escrever o seu próprio** processamento de cartão: quase nunca.

## Perguntas de Entrevista

- O provedor não respondeu. O que você mostra ao cliente?
- Por que a chave é criada com o pagamento, e não a cada tentativa?
- Como alguém pode usar um webhook sem conferência?
- O que a conferência diária acha que o código não achou?

## Referências

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 11, "Payment System"](https://bytebytego.com)
- [Stripe API Reference — Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Airbnb Engineering — "Avoiding double payments in a distributed payments system"](https://medium.com/airbnb-engineering/avoiding-double-payments-in-a-distributed-payments-system-2981f6b070bb)
- [Square Engineering — "Books, an immutable double-entry accounting database service"](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/)
