---
version: 1.1
updatedAt: 2026-12-24
title: "Relógios Lógicos e Geração de IDs Ordenados"
description: "Com um relógio 500 ms atrasado, a última escrita se perdeu em 50% dos casos. Como ordenar eventos sem confiar na hora: relógios de Lamport, vetores de versão, e um contador em um lugar só."
difficulty: Advanced
readingTime: 5
tags:
  - Sistemas Distribuídos
  - Consistência
  - Geração de IDs
  - Ordenação
prerequisites:
  - Linearizability
related:
  - label: "Distributed ID Generation"
    slug: distributed-id-generation
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: "Linearizability"
    slug: linearizability
  - label: "Multi-Leader and Leaderless Replication"
    slug: multi-leader-and-leaderless-replication
---

## Visão Geral

Dois servidores gravam a hora junto com cada mudança, e a maior hora ganha. Parece justo. Com um dos relógios só 500 ms atrasado, a última mudança se perdeu em **50,3%** dos casos, em uma simulação com 10.000 pares de escritas.

Os relógios de duas máquinas nunca são iguais. Esta lição mostra como ordenar eventos com números que contam, e não com a hora.

## "Antes" Sem Relógio

Só há duas formas de saber que A veio antes de B:

- os dois aconteceram na **mesma máquina**, nessa ordem;
- o B recebeu uma **mensagem** do A, direto ou por meio de outros.

Se nenhuma das duas é verdade, os dois são **concorrentes**: nenhum sabia do outro. Não existe ordem certa entre eles, mesmo que os relógios mostrem horas diferentes.

## O Relógio de Lamport

Cada máquina tem um contador. Ele soma 1 para cada evento, manda o número nas mensagens e, ao receber um maior, pula para a frente dele:

```javascript
class LamportClock {
  time = 0;

  tick() {
    return ++this.time;
  }

  receive(remote) {
    this.time = Math.max(this.time, remote) + 1;
    return this.time;
  }
}
```

```mermaid
sequenceDiagram
    participant A as Pedidos
    participant B as Estoque
    A->>A: 1, cria o pedido
    A->>B: 2, envia
    B->>B: 3, recebe
    B->>B: 4, reserva
```

A garantia: se A influenciou B, o número de A é menor. A hora do dia não importa.

O contrário **não** é verdade. Uma terceira máquina, sem contato com as outras, teria seu primeiro evento com o número 1. Isso não quer dizer que ele veio antes da reserva, com o número 4. Eles são concorrentes.

Para uma ordem completa, desempate com o nome da máquina. Todos chegam à mesma ordem, mesmo que não seja a real.

## Vetores de Versão: Descobrir o Conflito

O Lamport **esconde** o que é concorrente. Quando você precisa descobrir isso, guarde um contador para cada máquina:

| Versão 1 | Versão 2 | Conclusão |
|---|---|---|
| `{a: 2, b: 1}` | `{a: 1, b: 1}` | a 1 é mais nova |
| `{a: 2, b: 1}` | `{a: 1, b: 2}` | **conflito**: nenhuma sabia da outra |

Na segunda linha, "a maior ganha" perderia uma mudança sem avisar. Com o vetor, você pode mostrar as duas ao usuário ou juntá-las. Alguns tipos de dado se juntam sozinhos: veja [CRDTs](crdts-counters-and-sets-that-merge).

O custo é guardar um número por máquina com cada dado.

## Qual Usar

| Você precisa | Use |
|---|---|
| Ordenar por data aproximada | a hora, ou um [UUID v7](distributed-id-generation) |
| Saber que o efeito vem depois da causa | relógio de Lamport |
| Descobrir mudanças feitas ao mesmo tempo | vetor de versão |
| Saber quem chegou primeiro, e decidir agora | **um contador em um lugar só** |

A última linha é a mais comum em sistemas reais. "Quem pegou o nome de usuário?" não tem resposta com Lamport: quando você decide, um número menor ainda pode estar a caminho. Alguém central precisa decidir: um `UNIQUE` ou uma sequência no banco, ou [consenso](consensus-and-coordination-services).

Se a hora for mesmo necessária, existe uma mistura, chamada **relógio lógico híbrido**: ele usa a hora e a corrige com um contador. CockroachDB e YugabyteDB usam isso.

## Trade-offs

- **A hora** é fácil de ler, e mente na ordem.
- **O Lamport** é um número, e não diz o que é concorrente.
- **Os vetores** dizem tudo, e crescem com o número de máquinas.
- **Um contador central** é o mais simples e o mais forte, e é um ponto por onde todos passam.

## Perguntas de Entrevista

- Por que "a maior hora ganha" perde mudanças?
- Se o evento A tem número de Lamport menor que o B, o A veio primeiro?
- O que um vetor de versão descobre que o Lamport não descobre?
- Por que escolher o dono de um nome de usuário precisa de uma decisão central?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Capítulo 10, "Consistency and Consensus", seção "ID Generators and Logical Clocks"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Leslie Lamport — "Time, Clocks, and the Ordering of Events in a Distributed System"](https://dl.acm.org/doi/10.1145/359545.359563)
- [Twitter Engineering — "Announcing Snowflake"](https://blog.twitter.com/engineering/en_us/a/2010/announcing-snowflake)
- [Tushar Deepak Chandra e Sam Toueg — "Unreliable Failure Detectors for Reliable Distributed Systems"](https://dl.acm.org/doi/10.1145/226643.226647)
- [Sandeep Kulkarni, Murat Demirbas, Deepak Madeppa, Bharadwaj Avva, e Marcelo Leone — "Logical Physical Clocks and Consistent Snapshots in Globally Distributed Databases"](https://cse.buffalo.edu/tech-reports/2014-04.pdf)
