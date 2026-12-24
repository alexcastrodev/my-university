---
version: 1.1
updatedAt: 2026-12-24
title: "Idempotência em Sistemas Distribuídos"
description: "Um jeito comum de usar a chave de idempotência cobrou duas vezes quando o servidor caiu no meio. Como gravar a chave antes, repassá-la ao provedor de pagamento e deixar seguro um consumidor de mensagens."
difficulty: Intermediate
readingTime: 8
tags:
  - Sistemas Distribuídos
  - Tolerância a Falhas
  - Design de API
  - Consistência de Dados
  - Mensageria
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
related:
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "The Saga Pattern"
    slug: saga-pattern
  - label: "Designing a Payment System"
    slug: payment-system-design
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
---

## Visão Geral

O cliente clica em "Pagar", o servidor cobra o cartão e cai antes de responder. O cliente tenta de novo. Na versão que muitos tutoriais mostram, meu teste cobrou **duas vezes**, mesmo com uma chave de idempotência. Esta lição mostra por quê, e a versão que cobrou uma vez só.

Uma operação é idempotente quando rodar duas vezes tem o mesmo efeito de rodar uma. Isso importa porque um cliente que não recebe resposta não sabe se o pedido se perdeu, ou se só a resposta se perdeu. Só resta tentar de novo.

Rodei tudo com o PostgreSQL 18.

## O Que Já É Idempotente

| Operação | Rodar duas vezes |
|---|---|
| Definir o nome como "Ana" | mesmo resultado |
| Apagar o pedido 5 | mesmo resultado |
| Somar 10 ao saldo | **diferente** |
| Cobrar o cartão, mandar um e-mail | **diferente** |

Quando der, grave o valor final e não a mudança. Quando não der, use uma chave.

## A Chave de Idempotência

O cliente cria um código único **antes da primeira tentativa** e manda o mesmo em todas as repetições:

```
POST /payments
Idempotency-Key: 3f7d1b2e-9c04-4a55-b8e1-77a2d0c4e991
```

O servidor guarda a chave em uma tabela. A chave primária garante que só um pedido ganha:

```sql
CREATE TABLE idempotency_keys (
  key          uuid PRIMARY KEY,
  request_hash text NOT NULL,
  status       text NOT NULL DEFAULT 'in_progress',
  response     jsonb,
  locked_at    timestamptz NOT NULL DEFAULT now()
);
```

## O Erro: Tudo em Uma Transação

O exemplo de costume abre uma transação, grava a chave, cobra e fecha a transação. Parece seguro, e tem dois problemas:

| Teste | O que aconteceu |
|---|---|
| 5 pedidos juntos | cobrou uma vez, mas 4 receberam erro de chave duplicada |
| O servidor cai depois de cobrar | a transação é desfeita, **a chave some**, e a próxima tentativa cobra de novo: 2 cobranças |

O banco consegue desfazer o próprio trabalho. Ele não consegue desfazer uma cobrança que já aconteceu em outra empresa.

## A Versão Que Funcionou

1. Grave a chave em uma transação própria, antes de cobrar.
2. Cobre, **mandando a mesma chave ao provedor de pagamento**.
3. Grave a resposta.

Este comando faz o passo 1. Ele só devolve uma linha para quem pode continuar:

```sql
INSERT INTO idempotency_keys (key, request_hash)
VALUES ($1, $2)
ON CONFLICT (key) DO UPDATE SET locked_at = now()
WHERE idempotency_keys.status = 'in_progress'
  AND idempotency_keys.request_hash = excluded.request_hash
  AND idempotency_keys.locked_at < now() - interval '1 minute'
RETURNING key;
```

Se ele não devolver nada, leia a linha e responda:

| Situação | Resposta |
|---|---|
| Já terminou | a resposta gravada |
| Ainda em andamento | `409`, tente mais tarde |
| Mesma chave com outro conteúdo | `422` |

```mermaid
sequenceDiagram
    participant C as Cliente
    participant S as Servidor
    participant P as Provedor de pagamento
    C->>S: pagar, chave K
    S->>S: grava K
    S->>P: cobrar, chave K
    Note over S: cai
    C->>S: pagar, chave K (1 minuto depois)
    S->>P: cobrar, chave K
    P-->>S: já cobrado, mesma resposta
    S-->>C: pago
```

A parte com `1 minute` cuida do servidor que caiu: depois desse tempo, um outro pedido pode assumir. No meu teste, 5 pedidos juntos depois do prazo resultaram em um continuando e 4 recebendo `409`. O provedor foi chamado duas vezes no total, com a mesma chave, e houve **uma cobrança**.

Isso depende do passo 2. Sem uma chave no provedor, ninguém consegue saber se a primeira cobrança aconteceu. O Stripe, por exemplo, aceita o cabeçalho `Idempotency-Key`.

O minuto precisa ser maior que o maior tempo que a operação pode levar.

## Em Mensagens

Kafka, RabbitMQ e SQS podem entregar a mesma mensagem mais de uma vez. Aqui tudo fica no seu banco, então um comando só resolve:

```sql
WITH new AS (INSERT INTO seen VALUES ($1) ON CONFLICT DO NOTHING RETURNING event_id)
UPDATE balance SET total = total + 10 WHERE id = 1 AND EXISTS (SELECT 1 FROM new);
```

Entreguei 5 mensagens de 2 eventos diferentes, ao mesmo tempo. O saldo ficou em 20, e não em 50. O registro do evento e a mudança do saldo acontecem juntos, ou nenhum acontece.

## Erros Comuns

- **Criar a chave só na hora de repetir.** A primeira tentativa tinha outra chave, ou nenhuma.
- **Consultar a chave em uma réplica.** Ela pode estar atrasada e ainda não ter a chave. Use o primário.
- **Consultar primeiro e gravar depois**, em dois comandos. Dois pedidos juntos passam.
- **Apagar as chaves cedo demais.** Quem tenta de novo no dia seguinte é cobrado outra vez. O Stripe guarda por pelo menos 24 horas.

## Trade-offs

- **Uma escrita a mais para cada operação**, e uma tabela para limpar.
- **Precisa da colaboração do cliente**, mandando a mesma chave.
- **Não organiza a ordem.** Duas operações diferentes ainda podem chegar na ordem contrária.

## Perguntas de Entrevista

- Por que um cliente que recebeu um timeout não sabe se a operação aconteceu?
- Por que gravar a chave na mesma transação da cobrança não protege contra uma queda?
- O que o servidor deve responder se a chave ainda está em andamento?
- Como deixar um consumidor que soma ao saldo seguro contra mensagens repetidas?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications" (O'Reilly, 2017)](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) — Capítulo 11, "Stream Processing," seção sobre semântica de exatamente-uma-vez.
- [Stripe, "Idempotent requests" (Stripe API Reference)](https://docs.stripe.com/api/idempotent_requests) — o contrato documentado para chaves de idempotência, incluindo tratamento de incompatibilidade de hash de requisição e a janela de retenção de 24 horas.
- [Brandur Leach (Stripe), "Designing robust and predictable APIs with idempotency"](https://stripe.com/blog/idempotency) — o requisito de leitura primária-vs-réplica e o raciocínio por trás do design baseado em restrição única.
- [Malcolm Featonby, "Making retries safe with idempotent APIs" (Amazon Builders' Library, 2021)](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-apis/) — design de token de requisição do cliente e a recomendação de rejeitar um token reusado com parâmetros incompatíveis em vez de silenciosamente executá-lo.
