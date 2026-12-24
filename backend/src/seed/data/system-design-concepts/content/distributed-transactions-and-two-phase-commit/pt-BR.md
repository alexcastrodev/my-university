---
version: 1.1
updatedAt: 2026-12-24
title: "Transações Distribuídas e Two-Phase Commit"
description: "Uma transação em dois bancos, com PREPARE e COMMIT PREPARED. Quando o coordenador some, a linha fica travada mesmo depois de reiniciar o banco. Como encontrar, resolver, e o que usar no lugar."
difficulty: Advanced
readingTime: 6
tags:
  - Transações Distribuídas
  - Two-Phase Commit
  - Consistência
  - Microsserviços
  - Mensageria
prerequisites:
  - Transactions, ACID, and Isolation Levels
related:
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "Outbox Pattern"
    slug: outbox-pattern
  - label: "The Saga Pattern"
    slug: saga-pattern
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Message Brokers: Queues vs Logs"
    slug: message-brokers-queues-vs-logs
---

## Visão Geral

Preparei uma transação no PostgreSQL e fechei a conexão. A linha ficou travada. Reiniciei o banco, e a linha **continuou travada**. Ficaria assim por anos, até alguém resolver à mão.

Esse é o preço do two-phase commit, ou 2PC. Ele permite confirmar junta uma transação que está em dois bancos: ou os dois gravam, ou nenhum grava.

Fiz os testes com dois PostgreSQL 18.

## Como Funciona

Mandar `COMMIT` para os dois não basta. O primeiro pode aceitar e o segundo pode cair, e não há como desfazer o primeiro. Por isso são duas fases:

```mermaid
sequenceDiagram
    participant C as Coordenador
    participant A as Banco A
    participant B as Banco B
    C->>A: preparar
    C->>B: preparar
    A-->>C: pronto
    B-->>C: pronto
    Note over C: grava a decisão
    C->>A: confirmar
    C->>B: confirmar
```

1. **Preparar**: cada banco grava tudo no disco e promete que consegue confirmar. Depois disso não pode mudar de ideia.
2. **Confirmar**: o coordenador grava a decisão e avisa todos. Se um não responde, ele insiste até conseguir.

No PostgreSQL:

```sql
BEGIN;
UPDATE accounts SET balance = balance - 10 WHERE id = 1;
PREPARE TRANSACTION 'transfer-81';

COMMIT PREPARED 'transfer-81';
```

Ele vem desligado. Para usar, `max_prepared_transactions` precisa ser maior que zero.

## Quando o Coordenador Some

Entre as duas fases, o banco está esperando. Ele não pode confirmar, porque o outro pode ter recusado. Não pode desfazer, porque o outro pode ter confirmado.

| O que testei, com uma transação esquecida | Resultado |
|---|---|
| Outra alteração na mesma linha | espera, até o limite de tempo |
| Ler a linha | funciona, com o valor antigo |
| Reiniciar o banco | a transação continua lá |
| `VACUUM` depois de 801 alterações na tabela | removeu **0** linhas mortas |

A última linha é a menos conhecida. Enquanto ela existe, o banco não consegue limpar de **nenhuma** tabela o que morreu depois dela, e tudo cresce. Depois de desfazê-la, o `VACUUM` removeu as 802.

Para encontrar e resolver:

```sql
SELECT gid, prepared, database FROM pg_prepared_xacts;

ROLLBACK PREPARED 'transfer-81';
```

Antes de fazer isso, veja o que o coordenador decidiu. Se o outro banco confirmou, desfazer aqui deixa os dois diferentes. Crie um alerta para transações preparadas há mais de alguns minutos.

## O Custo

| | Metade das transações levou até |
|---|---|
| Um banco | 0,3 ms |
| Dois bancos, com 2PC | 0,7 ms |

Isso foi na mesma máquina. Entre data centers, cada fase custa uma viagem pela rede, com as linhas travadas durante esse tempo.

## Onde Funciona Bem

**Dentro de um banco distribuído**, como Spanner, CockroachDB e YugabyteDB. Eles usam 2PC entre as suas partes, mas o coordenador tem cópias. Se uma máquina cai, outra continua com a mesma decisão. O problema desta lição praticamente some.

**Entre sistemas diferentes** (XA, em Java), é raro hoje. O Kafka e a maioria dos serviços HTTP não participam, e um sistema fora do ar para todos os outros.

## O Que Usar no Lugar

| Situação | Use |
|---|---|
| Gravar no banco e mandar uma mensagem | [outbox](outbox-pattern) |
| Vários serviços, cada um com seu banco | [saga](saga-pattern) |
| Tudo no mesmo banco | uma transação normal |

A melhor solução costuma ser manter juntos os dados que precisam mudar juntos.

## Trade-offs

- **O 2PC garante tudo ou nada**, e em troca para quando um participante para.
- **Saga e outbox não param**, mas por algum tempo os outros veem a operação pela metade.
- **Não ligue `max_prepared_transactions`** se ninguém usa. Assim ninguém cria uma transação esquecida por acidente.

## Perguntas de Entrevista

- Por que um banco preparado não pode decidir sozinho desfazer?
- O que acontece com o `VACUUM` quando há uma transação preparada esquecida?
- Por que o 2PC funciona bem dentro do CockroachDB e mal entre duas empresas?
- O que você usa para gravar um pedido e mandar uma mensagem sem 2PC?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 8, "Transactions", seções "Distributed Transactions" e "Exactly-Once Message Processing Revisited"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Jim Gray e Leslie Lamport — "Consensus on Transaction Commit" (ACM Transactions on Database Systems, 2006)](https://www.microsoft.com/en-us/research/publication/consensus-on-transaction-commit/)
- [Chris Richardson — "Pattern: Saga" (microservices.io)](https://microservices.io/patterns/data/saga.html)
- [Chris Richardson — "Pattern: Transactional outbox" (microservices.io)](https://microservices.io/patterns/data/transactional-outbox.html)
- [Oracle Java EE Tutorial — "Transactions in Java EE Applications"](https://docs.oracle.com/javaee/7/tutorial/transactions001.htm)
- [Google Cloud Spanner Documentation — "Transactions overview"](https://cloud.google.com/spanner/docs/transactions)
- [Google Cloud Spanner Whitepaper — "Life of Spanner Reads and Writes"](https://cloud.google.com/spanner/docs/whitepapers/life-of-reads-and-writes)
- [CockroachDB Docs — "Transaction Layer"](https://www.cockroachlabs.com/docs/stable/architecture/transaction-layer)
- [YugabyteDB Docs — "DocDB transactions layer"](https://docs.yugabyte.com/stable/architecture/transactions/)
