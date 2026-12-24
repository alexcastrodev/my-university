---
version: 1.1
updatedAt: 2026-12-24
title: "Desmembrando o Banco de Dados e a Arquitetura de Dataflow"
description: "O código gravava no banco e na busca. Com duas pessoas editando, 283 de 1.000 produtos ficaram diferentes entre os dois, sem nenhuma falha. Por que um lugar só deve decidir a ordem, e como refazer as cópias."
difficulty: Advanced
readingTime: 5
tags:
  - Streaming
  - Integração de Dados
  - Arquitetura Orientada a Eventos
  - Sistemas Distribuídos
  - Consistência de Dados
prerequisites:
  - Change Data Capture
related:
  - label: "Change Data Capture (CDC)"
    slug: change-data-capture
  - label: "Event Sourcing and CQRS"
    slug: event-sourcing-and-cqrs
  - label: "Dataflow Patterns: Databases, Services, and Events"
    slug: dataflow-patterns-databases-services-events
  - label: "Read/Write Splitting and CQRS-Lite"
    slug: read-write-splitting-and-cqrs-lite
  - label: "Stream Joins and Exactly-Once Processing"
    slug: stream-joins-and-exactly-once
---

## Visão Geral

O código grava o produto no banco e depois na busca. Duas pessoas editam o mesmo produto quase no mesmo momento. Em 1.000 produtos, **283** terminaram com um nome no banco e outro na busca. Nenhuma chamada falhou, e não houve erro no log.

Um sistema real tem vários lugares com dados: banco, busca, cache, relatórios. Esta lição mostra como mantê-los iguais.

Fiz o teste com o PostgreSQL 18, e uma segunda tabela no lugar da busca.

## Por Que Ficaram Diferentes

```mermaid
sequenceDiagram
    participant A as Ana
    participant D as Banco
    participant S as Busca
    participant B as Bia
    A->>D: nome = A
    B->>D: nome = B
    B->>S: nome = B
    A->>S: nome = A
    Note over D,S: banco: B, busca: A
```

Cada lugar recebeu as duas escritas em uma ordem diferente. Esse é o problema da **escrita dupla**, e ele aparece mesmo quando tudo funciona. Se a segunda chamada falhar, há mais um.

| Como a busca é atualizada | Diferentes, de 1.000 |
|---|---|
| O código grava nos dois lugares | **283** |
| O banco grava, e um log passa as mudanças em ordem | **0** |

## Uma Fonte, Várias Cópias

A solução é separar os dados em dois tipos:

- **A fonte**: um lugar que decide o que é verdade e em que ordem. Em geral, o seu banco.
- **As cópias**: busca, cache, relatórios. São feitas **a partir** da fonte, e ninguém grava nelas direto.

```mermaid
flowchart LR
    W["Gravar"] --> D[("Banco: a fonte")]
    D --> L["Mudanças, em ordem"]
    L --> S["Busca"]
    L --> C["Cache"]
    L --> R["Relatórios"]
```

As mudanças saem por [CDC](change-data-capture) ou [Outbox](outbox-pattern). Como todas as cópias seguem a mesma ordem, elas chegam ao mesmo resultado.

Um banco já faz isso por dentro: a tabela é a fonte, e os índices são cópias atualizadas a partir dela. A ideia de "desmontar o banco" é fazer o mesmo por fora, com uma ferramenta especializada para cada uso.

## A Melhor Parte: Refazer

Se uma cópia está errada, **apague e construa de novo**. Ela não tem nada que não esteja na fonte.

Isso muda a forma de trabalhar. Para mudar o formato da busca:

1. Crie um índice novo, ao lado do antigo.
2. Preencha a partir da fonte.
3. Compare os dois.
4. Mude as leituras para o novo. Se algo der errado, volte.

Se você não consegue refazer uma cópia, ela virou uma fonte sem ninguém decidir isso. Teste a reconstrução antes de precisar, e anote quanto tempo leva.

## Quanto Custa

- **As cópias estão atrasadas**, em geral menos de um segundo. Quem acabou de gravar pode não achar o produto na busca. Leia da fonte na tela que vem logo depois de gravar.
- **Cada cópia é mais um sistema** para instalar, acompanhar e pagar.
- **Uma regra como "nome único"** deve ser verificada na fonte. A cópia é sempre do passado.

Acompanhe o atraso de cada cópia e compare as contagens de vez em quando: um `count(*)` nos dois já descobre muita coisa.

## Comece com Menos

O PostgreSQL faz busca de texto, JSON, filas e vetores. Enquanto ele basta, há um lugar só, e nada disso é necessário. Separe uma parte quando tiver **medido** que ele não basta.

## Trade-offs

- **Um banco**: sempre igual, e com limites em cada especialidade.
- **Vários lugares**: cada um ótimo no seu trabalho, e sempre um pouco atrasado.
- **Gravar em dois lugares**: parece simples, e é a opção que não funciona.

## Perguntas de Entrevista

- Como banco e busca podem ficar diferentes sem nenhuma falha?
- Qual é a diferença entre uma fonte e uma cópia?
- Como mudar o formato de um índice de busca sem parar?
- Por que verificar um nome único na fonte, e não na busca?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 13, "A Philosophy of Streaming Systems", seções "Data Integration", "Unbundling Databases", "Designing Applications Around Dataflow", e "Aiming for Correctness"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Martin Kleppmann — "Turning the Database Inside-Out with Apache Samza" (Confluent)](https://www.confluent.io/blog/turning-the-database-inside-out-with-apache-samza/)
- [Jay Kreps — "Questioning the Lambda Architecture" (O'Reilly Radar)](https://www.oreilly.com/radar/questioning-the-lambda-architecture/)
- [J. H. Saltzer, D. P. Reed, e D. D. Clark — "End-to-End Arguments in System Design" (ACM Transactions on Computer Systems, 1984)](https://dl.acm.org/doi/10.1145/357401.357402)
- [Jay Kreps — "The Log: What every software engineer should know about real-time data's unifying abstraction" (LinkedIn Engineering)](https://web.archive.org/web/20260612105408/https://engineering.linkedin.com/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying)
