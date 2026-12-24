---
version: 1.1
updatedAt: 2026-12-24
title: "Linearizabilidade"
description: "Depois que uma escrita terminou, um nó do etcd ainda respondia o valor antigo. O que é um sistema se comportar como se houvesse uma cópia só, como isso difere de serializable, e quando vale pagar por isso."
difficulty: Advanced
readingTime: 5
tags:
  - Modelos de Consistência
  - Sistemas Distribuídos
  - Replicação
  - Consenso
prerequisites:
  - CAP Theorem
related:
  - label: "CAP Theorem"
    slug: cap-theorem
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Single-Leader Replication"
    slug: single-leader-replication
  - label: "Transactions: ACID and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "Logical Clocks and Ordered IDs"
    slug: logical-clocks-and-ordered-ids
---

## Visão Geral

Gravei `new` no etcd e recebi a confirmação. Em seguida, um dos nós, consultado com a opção rápida, respondeu `old`. Com a opção normal, o mesmo nó **recusou** responder. A diferença entre as duas opções se chama linearizabilidade.

Um sistema é linearizável quando se comporta como se houvesse **uma cópia só** do dado. Depois que uma escrita termina, ninguém mais vê o valor antigo, em nenhum nó.

Fiz os testes com o etcd 3.5 e o PostgreSQL 18.

## A Regra

```mermaid
sequenceDiagram
    participant A as Ana
    participant S as Sistema
    participant B as Bia
    A->>S: gravar novo
    S-->>A: ok
    B->>S: ler
    S-->>B: novo, sempre
```

- **A escrita terminou antes de a leitura começar**: a leitura precisa ver o valor novo.
- **As duas aconteceram ao mesmo tempo**: qualquer um dos dois valores é aceito.
- **Alguém já viu o novo**: ninguém mais pode ver o antigo depois.

A terceira é a que as pessoas esquecem. Bia atualiza a página e vê o placar final do jogo. Carlos atualiza depois e vê o jogo ainda rolando. O dado vai chegar, mas o sistema voltou no tempo.

## Onde Falha Sem Ninguém Perceber

| Onde li, logo depois de gravar | Resultado |
|---|---|
| etcd, leitura normal | o valor novo, ou um erro se isolado |
| etcd, nó isolado, opção `serializable` | o valor antigo |
| PostgreSQL, leitura da réplica | em 472 de 500, a linha nova não estava lá |
| PostgreSQL, leitura do primário | o valor novo |

Um banco com um primário só é linearizável se você **ler do primário**. Um cache na frente dele também quebra a regra.

No Cassandra, nem `QUORUM` garante isso em todos os casos. Use uma transação leve (`IF`).

## Não É o Mesmo Que Serializable

Os nomes são parecidos, e as ideias são diferentes:

| | Linearizável | Serializable |
|---|---|---|
| Sobre | um dado | transações com vários |
| Promete | a leitura é recente | o resultado é igual a rodar uma por vez |
| Protege de | valores antigos | combinações erradas, como no [plantão das médicas](transactions-acid-and-isolation-levels) |

Um banco pode ser serializable e responder dado velho. Os dois juntos se chamam *strict serializability*, e o Spanner oferece.

Um detalhe confunde mais: no etcd, a opção chamada `serializable` é justamente a que aceita dado velho.

## Quando Você Precisa

- **Trava e líder**: dois servidores não podem achar que ganharam.
- **Valor único**: nome de usuário, cupom que só pode ser usado uma vez.
- **Não vender o que não existe**: o último item do estoque.
- **Dois caminhos para a mesma informação**: você grava uma foto e manda uma mensagem. Se a mensagem chega antes e a leitura da foto é de uma réplica atrasada, a foto "não existe".

Para o valor único, um `UNIQUE` no primário já resolve.

Você não precisa disso para feed, contadores, busca e relatórios.

## O Preço

Para ter certeza do último valor, o nó precisa falar com outros antes de responder. Isso custa uma viagem pela rede em cada operação, e para quando não há maioria. É a escolha do [teorema CAP](cap-theorem).

Entre continentes, uma viagem leva mais de 100 ms. Por isso bancos distribuídos deixam escolher o nível em cada leitura.

## Trade-offs

- **Simplifica o código**: você não precisa pensar em cópias velhas.
- **É mais lento**, e para em uma falha de rede.
- **Use nos poucos dados que precisam**, e aceite algum atraso no resto.

## Perguntas de Entrevista

- Uma escrita terminou e outro usuário ainda vê o valor antigo. É linearizável?
- Qual é a diferença entre linearizável e serializable?
- Por que ler de uma réplica quebra a regra?
- Cite duas situações em que um valor antigo causa dano real.

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 10, "Consistency and Consensus", seção "Linearizability"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Herlihy e Wing — "Linearizability: A Correctness Condition for Concurrent Objects" (ACM TOPLAS 1990)](https://dl.acm.org/doi/10.1145/78969.78972)
- [Gilbert e Lynch — "Brewer's Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services"](https://groups.csail.mit.edu/tds/papers/Gilbert/Brewer2.pdf)
- [Martin Kleppmann — "Please stop calling databases CP or AP"](https://martin.kleppmann.com/2015/05/11/please-stop-calling-databases-cp-or-ap.html)
- [Apache ZooKeeper Programmer's Guide — Consistency Guarantees](https://zookeeper.apache.org/doc/r3.9.4/zookeeperProgrammers.html#ch_zkGuarantees)
- [etcd Documentation — Consistency](https://etcd.io/docs/v3.5/learning/api_guarantees/)
- [Google Cloud Spanner Documentation — TrueTime and External Consistency](https://cloud.google.com/spanner/docs/true-time-external-consistency)
