---
version: 1.1
updatedAt: 2026-12-24
title: Transações, ACID, e Níveis de Isolamento
description: "Dez conexões somaram 1 ao mesmo número 500 vezes, dentro de transações, e o resultado foi 66. O que cada nível de isolamento protege, medido em PostgreSQL e MySQL, e o jeito mais simples de corrigir."
difficulty: Intermediate
readingTime: 7
tags:
  - Bancos de Dados
  - Consistência de Dados
  - Transações
  - Concorrência
  - Fundamentos
prerequisites:
  - SQL básico (SELECT/UPDATE/transações)
  - O que é uma condição de corrida
related:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: CAP Theorem
    slug: cap-theorem
  - label: Consensus and Coordination Services
    slug: consensus-and-coordination-services
---

## Visão Geral

Dez conexões somaram 1 ao mesmo contador, 500 vezes no total. Cada uma dentro de uma transação. O resultado esperado era 500. Foi **66**, sem nenhum erro.

Uma transação garante que tudo é gravado ou nada é. Ela **não** garante, por padrão, que duas transações juntas deem o resultado certo. Esta lição mostra o que cada nível protege.

Fiz os testes com o PostgreSQL 18 e o MySQL 8.4.

## ACID

- **Atomicidade**: tudo, ou nada.
- **Consistência**: as regras que você declarou, como `UNIQUE` e `CHECK`, são sempre respeitadas.
- **Isolamento**: quanto uma transação vê das outras. É o assunto desta lição.
- **Durabilidade**: depois do `COMMIT`, uma queda não apaga o dado.

## A Atualização Perdida

O código do começo lia o valor, somava 1 na aplicação e gravava:

| No PostgreSQL | Valor final, de 500 | Repetições |
|---|---|---|
| `read committed` (o padrão): lê e grava | **66** | 0 |
| `UPDATE ... SET v = v + 1` | 500 | 0 |
| `SELECT ... FOR UPDATE`, depois grava | 500 | 0 |
| `repeatable read`: lê e grava | 500 | 2.665 |

Duas transações leem 10, as duas gravam 11, e uma soma some.

A melhor solução é a mais simples: **deixe o banco fazer a conta**, com `v = v + 1`. Quando a conta precisa ficar na aplicação, use `FOR UPDATE`: quem chega depois espera.

Com `repeatable read`, o PostgreSQL percebe o conflito e devolve um erro (`40001`). Seu código precisa repetir a transação inteira.

**No MySQL, o mesmo nome não protege.** Com `repeatable read`, que é o padrão dele, sobraram 51 de 500 e não houve erro nenhum.

## Quando as Linhas São Diferentes

Uma regra: cada plantão precisa de pelo menos uma médica. Ana e Bia estão de plantão, e as duas pedem para sair no mesmo momento. Cada transação conta duas, pensa "posso sair" e altera a **sua própria** linha.

```mermaid
sequenceDiagram
    participant A as Ana
    participant D as Banco
    participant B as Bia
    A->>D: quantas há? 2
    B->>D: quantas há? 2
    A->>D: Ana sai
    B->>D: Bia sai
    Note over D: ninguém de plantão
```

Repeti isso em 200 plantões:

| Nível | Plantões sem médica |
|---|---|
| `read committed` | 200 |
| `repeatable read` | **200** |
| `serializable` | 0, com 200 erros para repetir |

Como as linhas são diferentes, não há conflito visível. Isso se chama *write skew*. Só o `serializable` percebeu.

## O Que Cada Nível Protege

No PostgreSQL:

| Problema | `read committed` | `repeatable read` | `serializable` |
|---|---|---|---|
| Ver dado ainda não confirmado | protege | protege | protege |
| Duas leituras com respostas diferentes | não | protege | protege |
| Atualização perdida | não | protege, com erro | protege, com erro |
| Write skew | não | **não** | protege, com erro |

## Como Escolher

1. **Coloque a regra no banco** quando couber: `UNIQUE`, `CHECK`, `v = v + 1`. Funciona em qualquer nível.
2. **Trave a linha** com `FOR UPDATE` quando precisa ler, decidir e gravar.
3. **Use `serializable`** quando a regra envolve várias linhas. E repita no erro `40001`.

Para o plantão, há outro jeito sem `serializable`: travar uma linha que representa o plantão antes de contar.

Mantenha as transações curtas. Não chame outro serviço dentro de uma: veja [Travas no Nível da Aplicação](application-level-locks-for-external-io-critical-sections).

## Trade-offs

- **Um nível mais alto** protege mais, e exige um código que repete.
- **Travas não geram erros**, e fazem as pessoas esperar. Em ordem diferente, duas transações podem se bloquear (*deadlock*).
- **O nome do nível não diz tudo.** Veja a documentação do seu banco.

## Perguntas de Entrevista

- Por que 500 somas em transações resultaram em 66?
- Qual é a diferença entre `repeatable read` no PostgreSQL e no MySQL?
- Por que `repeatable read` não protege a regra do plantão?
- O que seu código precisa fazer com o erro `40001`?

## Referências

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2ª Edição](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Capítulo 8, "Transactions"
- [PostgreSQL Documentation — Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html)
- [MySQL Reference Manual — InnoDB Transaction Isolation Levels](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)
- [Jepsen — Analyses](https://jepsen.io/analyses) (violações de nível de isolamento encontradas em bancos de dados reais sob teste)
