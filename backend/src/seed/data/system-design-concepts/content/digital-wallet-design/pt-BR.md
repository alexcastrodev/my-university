---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando uma Carteira Digital"
description: "Lendo o saldo e gravando de volta, 10 contas foram de 1 milhão para 4,5 milhões de centavos em 8 segundos. Travando na ordem errada, passaram só 37 transferências. Na ordem certa, 46.928. A transferência e o livro de uma carteira."
difficulty: Advanced
readingTime: 6
tags: [Consistência de Dados, Transações ACID, Idempotência, Tolerância a Falhas]
prerequisites: ["Designing a Payment System", "Transactions, ACID, and Isolation Levels"]
related:
  - {label: "Designing a Payment System", slug: payment-system-design}
  - {label: "The Transactional Outbox Pattern", slug: outbox-pattern}
  - {label: "Transactions, ACID, and Isolation Levels", slug: transactions-acid-and-isolation-levels}
  - {label: "Idempotency in Distributed Systems", slug: idempotency}
---

## Visão Geral

Dez contas, 1 milhão de centavos no total, e 20 conexões fazendo transferências entre elas por 8 segundos. Dinheiro não entra nem sai, então o total não pode mudar.

| Como | Total no fim | Transferências |
|---|---|---|
| Ler o saldo, calcular, gravar | **4.509.102** | 84.194 |
| `UPDATE` condicional, sem ordem fixa | 1.000.000 | **37** |
| Travar as duas contas em ordem de `id` | 1.000.000 | **46.928** |

A primeira criou 3,5 milhões do nada. A segunda está certa, e quase para. Esta lição mostra a terceira, e por que cada parte dela existe.

Fiz os testes com o PostgreSQL 18.

## O Que Deu Errado

**Ler, calcular, gravar.** Duas transferências leem o saldo 100 ao mesmo tempo. Uma grava 90, a outra grava 150. A primeira mudança some.

**Sem ordem.** Ana manda para Bia e, ao mesmo tempo, Bia manda para Ana. Cada transação trava uma conta e espera a outra:

```mermaid
flowchart LR
    T1["Transferência 1: segura Ana"] -->|"espera"| B["Bia"]
    T2["Transferência 2: segura Bia"] -->|"espera"| A["Ana"]
    A -.-> T1
    B -.-> T2
```

É um **deadlock**. O PostgreSQL espera 1 segundo antes de procurar um, e cancela uma das duas. Com só 10 contas, quase todas as conexões ficaram esperando. Em um sistema real há mais contas, e o mesmo acontece em volta das mais movimentadas.

## A Transferência

```sql
CREATE TABLE account (
  id      bigint PRIMARY KEY,
  balance bigint NOT NULL CHECK (balance >= 0)
);

CREATE TABLE entry (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id bigint NOT NULL,
  account_id  bigint NOT NULL REFERENCES account,
  amount      bigint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (transfer_id, account_id)
);
```

```sql
BEGIN;

SELECT 1 FROM account
WHERE id IN (7, 3)
ORDER BY id
FOR UPDATE;

UPDATE account SET balance = balance - 500
WHERE id = 7 AND balance >= 500;

UPDATE account SET balance = balance + 500
WHERE id = 3;

INSERT INTO entry (transfer_id, account_id, amount)
VALUES (91, 7, -500), (91, 3, 500);

COMMIT;
```

- **`ORDER BY id ... FOR UPDATE`**: todos travam na mesma ordem, então não se forma um círculo.
- **`balance >= 500`**: se zero linhas mudarem, não há saldo. Faça `ROLLBACK`.
- **`CHECK (balance >= 0)`**: uma última barreira, para o código que alguém vai escrever no ano que vem.
- **`UNIQUE (transfer_id, account_id)`**: a mesma transferência enviada duas vezes é recusada. Veja [Idempotência](idempotency).

## O Livro

O saldo diz **quanto**. O livro (`entry`) diz **por quê**. Cada transferência grava duas linhas que somam zero: são as partidas dobradas, usadas há mais de 500 anos.

- Nunca altere nem apague uma linha. Um erro se corrige com uma transferência nova, no sentido contrário.
- A soma de todas as linhas é sempre zero.
- A soma das linhas de uma conta é o saldo dela.

Confira as duas últimas todo dia. Se não baterem, pare e descubra.

## Por Que Guardar Também o Saldo

| Somar o histórico de uma conta | Tempo |
|---|---|
| 2 mil linhas | 0,2 ms |
| 1 milhão de linhas | **40,1 ms** |

Para contas comuns, somar bastaria. Para a conta de uma loja grande, não. Guarde o saldo e altere **na mesma transação** que o livro.

## A Conta Muito Movimentada

A conta da empresa recebe de todos, e cada transferência espera a anterior soltar a linha. Duas saídas:

- **Divida** em 10 subcontas, e escolha uma ao acaso para receber.
- **Só grave no livro**, e some o saldo de vez em quando. Serve para contas que só recebem.

## Dois Bancos

Se as contas estão em bancos diferentes, uma transação não cobre os dois. Tire do primeiro, registre "em trânsito", e coloque no segundo, repetindo até conseguir: veja [Saga](saga-pattern).

Entre os dois passos, o dinheiro está em uma conta chamada "em trânsito", e não perdido. Evite isso enquanto um banco bastar: 46 mil transferências em 8 segundos, todas nas mesmas 10 contas, é mais do que a maioria precisa.

## Trade-offs

- **Travar em ordem**: certo e simples, e as transferências da mesma conta esperam.
- **Livro e saldo**: histórico completo e leitura rápida, e dois lugares que precisam bater.
- **Inteiros em centavos**: exatos, e o arredondamento de porcentagens precisa de uma regra escrita.

## Perguntas de Entrevista

- Por que ler e depois gravar cria dinheiro?
- Como a ordem das travas evita um deadlock?
- Por que nunca corrigir uma linha do livro?
- O que fazer com uma conta que recebe mil transferências por segundo?

## Referências

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 12, "Digital Wallet"](https://bytebytego.com)
- [PostgreSQL Documentation — Explicit Locking (row-level locks and `SELECT ... FOR UPDATE`)](https://www.postgresql.org/docs/current/explicit-locking.html)
- [Square Engineering — "Books, an immutable double-entry accounting database service"](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/)
- [Stripe — "Ledger: Stripe's system for tracking and validating money movement"](https://stripe.com/blog/ledger-stripe-system-for-tracking-and-validating-money-movement)
