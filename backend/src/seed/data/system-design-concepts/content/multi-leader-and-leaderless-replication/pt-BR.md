---
version: 1.1
updatedAt: 2026-12-24
title: "Replicação Multi-Líder e Sem Líder"
description: "Dois servidores PostgreSQL aceitaram escritas na mesma linha. Cada um ficou com o valor do outro, e nenhum cliente viu erro. Quando vários lugares podem gravar, como os conflitos são resolvidos, e o que um quórum garante."
difficulty: Advanced
readingTime: 6
tags:
  - Replicação
  - Sistemas Distribuídos
  - Modelos de Consistência
  - Resolução de Conflitos
prerequisites:
  - Single-Leader Replication
related:
  - label: "Single-Leader Replication"
    slug: single-leader-replication
  - label: "Designing a Distributed Key-Value Store"
    slug: key-value-store-design
  - label: "CAP Theorem"
    slug: cap-theorem
---

## Visão Geral

Configurei dois servidores PostgreSQL para aceitar escritas e copiar um para o outro. Ao mesmo tempo, mudei o título de uma página para `B` no primeiro e para `C` no segundo. Os dois responderam "ok". Quando trocaram as mudanças, o primeiro tinha `C` e o segundo tinha `B`. **Eles trocaram os valores**, e vão ficar diferentes para sempre.

Com mais de um lugar aceitando escritas, conflitos existem. Esta lição mostra os dois modelos e as formas de lidar com eles.

Fiz os testes com o PostgreSQL 18 e replicação lógica nas duas direções.

## Vários Líderes

Cada região tem o próprio líder, e eles copiam um para o outro:

```mermaid
flowchart LR
    U1["Usuários na Europa"] --> A["Líder 1"]
    U2["Usuários no Brasil"] --> B["Líder 2"]
    A <-->|"mudanças, depois"| B
```

- **Serve para**: gravar perto do usuário, e continuar quando a ligação entre regiões cai.
- **Também aparece em** aplicações que funcionam sem internet: cada celular é um líder, e sincroniza depois.

O que aconteceu no meu teste:

| Conflito | Resultado |
|---|---|
| A mesma linha alterada dos dois lados | cada lado com um valor diferente, e só uma linha no log |
| O mesmo nome de usuário criado dos dois lados | os dois aceitaram, e depois a **replicação parou** |

No segundo, a cópia tentou inserir, encontrou o nome já lá e falhou. Repetiu o erro a cada 5 segundos, e nada gravado depois chegou. Alguém precisa resolver à mão.

Um `UNIQUE`, um saldo que não pode ficar negativo e uma sequência numérica só funcionam **dentro** de cada líder. Se você precisa dessas regras, use [um líder só](single-leader-replication).

## Como Resolver Conflitos

Do mais simples ao mais completo:

1. **Evite.** Cada dado tem um dono: os usuários do Brasil só gravam no Brasil. Resolve a maioria dos casos.
2. **O último ganha.** Fácil, e perde mudanças. Com um relógio 500 ms atrasado, a mais recente se perdeu em 50% dos pares: veja [Relógios Lógicos](logical-clocks-and-ordered-ids).
3. **Guarde os dois** e deixe a aplicação ou o usuário decidir.
4. **Tipos que se juntam sozinhos**, os [CRDTs](crdts-counters-and-sets-that-merge). Servem para contadores, conjuntos e texto.

Nenhum deles resolve "não vender o último item duas vezes". Isso exige concordar **antes** de responder.

## Sem Líder

No Cassandra e no ScyllaDB, o cliente manda a escrita para vários nós ao mesmo tempo. O DynamoDB, apesar da origem do nome, tem um líder para cada partição.

Três números definem o comportamento:

- **N**: quantas cópias existem.
- **W**: quantas precisam confirmar uma escrita.
- **R**: quantas são consultadas em uma leitura.

Se **W + R > N**, pelo menos um dos nós lidos tem a última escrita confirmada. Isso se chama *quórum*.

| N = 3 | Nós que podem falhar | Leitura depois de uma escrita |
|---|---|---|
| W = 2, R = 2 | 1 | encontra a nova |
| W = 1, R = 1 | 2 | pode encontrar a velha |
| W = 3, R = 1 | 0 ao gravar, 2 ao ler | encontra a nova |

A parte boa: um nó lento ou morto não atrapalha ninguém, e não há troca de líder.

O quórum não garante tudo. Duas escritas ao mesmo tempo ainda entram em conflito, e uma escrita que falhou pode ficar em um dos nós. Para "só se não existir", o Cassandra tem o `IF NOT EXISTS`, mais lento.

Os nós que perderam uma escrita a recebem depois de três formas: na próxima leitura, por um recado guardado por outro nó, ou em uma comparação completa com [Árvores de Merkle](merkle-trees).

## Qual Usar

| Situação | Modelo |
|---|---|
| Quase tudo | um líder |
| Funciona sem internet, ou pessoas editando juntas | vários líderes, com CRDT |
| Gravar em várias regiões, cada dado com um dono | vários líderes |
| Volume muito alto de escritas, e um valor velho é aceito | sem líder |

## Trade-offs

- **Gravar perto do usuário** é rápido, e o conflito aparece depois do "ok".
- **Sem líder** não há failover, e há trabalho para a aplicação.
- **Toda regra sobre o todo** (único, máximo, mínimo) precisa de um lugar que decide.

## Perguntas de Entrevista

- Dois líderes aceitaram valores diferentes para a mesma linha. O que pode acontecer?
- Por que o `UNIQUE` não protege com dois líderes?
- Com N = 3, por que W = 2 e R = 2 encontra a última escrita?
- Qual é a forma mais simples de evitar conflitos entre regiões?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 6, "Replication", seções "Multi-Leader Replication" e "Leaderless Replication"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Shapiro, Preguiça, Baquero, Zawirski — "Conflict-Free Replicated Data Types" (INRIA / SSS 2011)](https://inria.hal.science/inria-00609399)
- [DeCandia et al., "Dynamo: Amazon's Highly Available Key-value Store" (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Ink & Switch — "Local-First Software: You Own Your Data, in Spite of the Cloud"](https://www.inkandswitch.com/local-first/)
