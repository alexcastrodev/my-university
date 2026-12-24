---
version: 1.1
updatedAt: 2026-12-24
title: "Locks em Nível de Aplicação para Seções Críticas de I/O Externo"
description: "Uma transação aberta durante uma chamada de 1 segundo fez outro usuário esperar 41 segundos. Como usar uma linha com prazo como trava, e o erro de soltar uma trava que já é de outra pessoa."
difficulty: Intermediate
readingTime: 5
tags:
  - Sistemas Distribuídos
  - Concorrência
  - Consistência de Dados
  - Bancos de Dados
  - Confiabilidade
prerequisites:
  - Transactions, ACID, and Isolation Levels
  - Optimistic vs pessimistic locking basics
related:
  - label: "Distributed Transactions and Two-Phase Commit"
    slug: distributed-transactions-and-two-phase-commit
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
---

## Visão Geral

Um usuário clicou 50 vezes em um botão que chama um serviço de pagamento, que leva 1 segundo. O código travava a linha do usuário e fazia a chamada dentro da transação. **Outro** usuário, que só queria abrir uma página, esperou **41 segundos**.

Esta lição mostra por quê, e uma trava que não prende o banco durante a chamada.

Fiz os testes com o PostgreSQL 18 e um pool de 10 conexões.

## O Problema

```java
@Transactional
public void changePlan(long userId) {
    var user = users.findByIdForUpdate(userId);
    payments.charge(user);
    user.setPlan("pro");
}
```

Ele está certo em não cobrar duas vezes ao mesmo tempo. Mas a transação segura uma conexão durante a chamada inteira. Os 50 pedidos fazem fila pela mesma linha, 10 deles com uma conexão na mão. Não sobra conexão para o resto do site.

## A Trava É uma Linha com Prazo

Marque na linha que alguém está trabalhando, e **termine a transação**. Só então faça a chamada:

```sql
UPDATE users
SET locked_at = now(), lock_owner = gen_random_uuid()
WHERE id = 7
  AND (locked_at IS NULL OR locked_at < now() - interval '1 minute')
RETURNING lock_owner;
```

Se devolveu uma linha, a trava é sua: guarde o `lock_owner`. Se não devolveu nada, alguém está trabalhando: responda `409`.

```mermaid
sequenceDiagram
    participant A as Pedido A
    participant B as Pedido B
    participant D as Banco
    participant P as Pagamento
    A->>D: pega a trava
    D-->>A: ok
    B->>D: pega a trava
    D-->>B: não: 409
    A->>P: cobra (1 s)
    A->>D: grava e solta
```

| Com 50 cliques juntos | Na transação | Linha com prazo |
|---|---|---|
| Chamadas ao serviço de pagamento | 50, uma por vez | 1 |
| Respondidos com `409` | 0 | 49 |
| Outro usuário esperou até | **41 s** | menos de 1 ms |

## Por Que o Prazo

Se o servidor morrer no meio, ninguém solta a trava. Depois de 1 minuto, outro pedido pode pegá-la.

O prazo precisa ser maior que o pior caso da chamada, com todas as tentativas. Para isso, coloque um limite de tempo na chamada: sem ele, não existe pior caso.

## Solte Só o Que É Seu

Este é o erro que mais vejo, e estava na versão anterior desta lição. O código soltava a trava sem conferir de quem ela era:

1. O A pega a trava e demora mais que o prazo.
2. O B pega a trava, porque o prazo passou.
3. O A termina e solta. A trava era **do B**.
4. O C entra, com o B ainda trabalhando.

Reproduzi os quatro passos. A correção é uma condição:

```sql
UPDATE users SET locked_at = NULL
WHERE id = 7 AND lock_owner = $1;
```

| Soltar | O C, com o B ainda trabalhando |
|---|---|
| Sem conferir o dono | entrou |
| Conferindo o dono | foi recusado |

## Ela Não Impede Tudo

No passo 2, o A e o B trabalharam **juntos**. O prazo permite isso. Então a trava evita trabalho repetido, e não é uma garantia.

Para pagamentos, mande também uma [chave de idempotência](idempotency) ao serviço. Assim, mesmo que duas chamadas passem, a cobrança é uma.

## Outras Opções

| Opção | Quando |
|---|---|
| `SELECT ... FOR UPDATE` | o trabalho é só no banco, e rápido |
| Coluna de versão (`@Version`) | evitar que uma pessoa apague a mudança de outra. Não evita a chamada dupla |
| `pg_advisory_lock` | segura uma conexão o tempo todo: mesmo problema |
| Fila com um consumidor por usuário | o trabalho pode acontecer depois |
| Redis, etcd | vários bancos, ou nenhum: veja [Consenso](consensus-and-coordination-services) |

## Trade-offs

- **Usa o que você já tem**: uma coluna, sem outro sistema.
- **Todos precisam respeitá-la.** Um código que ignora a coluna altera a linha normalmente.
- **Depois de uma queda**, o usuário espera o fim do prazo.

## Perguntas de Entrevista

- Por que uma transação com uma chamada externa pode parar o site inteiro?
- Por que a trava precisa de um prazo, e como escolhê-lo?
- O que acontece se o código solta a trava sem conferir o dono?
- Por que você ainda precisa de uma chave de idempotência?

## Referências

- [PostgreSQL Documentation — Advisory Locks](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS)
- Martin Kleppmann, *Designing Data-Intensive Applications* (O'Reilly) — Capítulo 8, "The Trouble with Distributed Systems" (relógios, timeouts, e por que durações de lease são fundamentalmente um chute).
- Martin Kleppmann — ["How to do distributed locking"](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) — uma crítica ao Redlock que explica por que *qualquer* lock baseado em lease, apoiado em banco de dados ou Redis, só fornece uma garantia de eficiência, não de correção, a menos que combinado com fencing tokens.
- [db-scheduler — Task locking model](https://github.com/kagkarlsson/db-scheduler) — um agendador de jobs JDBC que usa a mesma técnica de reivindicar linha com timestamp para permitir que múltiplas instâncias peguem tarefas agendadas com segurança.
