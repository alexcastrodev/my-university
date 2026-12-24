---
version: 1.1
updatedAt: 2026-12-24
title: "Modelos de Dados Relacional vs. Documento"
description: "Renomear uma empresa levou 0,6 ms em tabelas e 64 ms em documentos, alterando 1.007 deles. Abrir um perfil foi 2,5 vezes mais rápido no documento. Quando juntar e quando separar, e como o PostgreSQL faz os dois."
difficulty: Beginner
readingTime: 5
tags:
  - Modelagem de Dados
  - NoSQL
  - Fundamentos
  - Design de Schema
prerequisites:
  - SQL básico
  - Fundamentos de JSON
related:
  - label: Polyglot Persistence
    slug: polyglot-persistence
  - label: Graph Data Models and Query Languages
    slug: graph-data-models-and-query-languages
  - label: "Operational vs. Analytical Systems: OLTP, OLAP, and Data Warehousing"
    slug: operational-vs-analytical-systems
---

## Visão Geral

Guardei 200 mil perfis profissionais de dois jeitos: em três tabelas (pessoa, emprego, empresa), e em um documento JSON por pessoa, com os empregos dentro.

| Operação | Tabelas | Documento |
|---|---|---|
| Abrir 100 perfis | 22,5 ms | **8,9 ms** |
| Renomear uma empresa | **0,6 ms**, 1 linha | 64 ms, 1.007 documentos |

O documento tem tudo junto, então lê em uma ida. A tabela tem cada fato em um lugar só, então muda em uma ida. A escolha é sobre **qual dos dois acontece no seu sistema**.

Rodei os dois no PostgreSQL 18, com `jsonb` para os documentos. No MongoDB os tempos são outros, e o raciocínio é o mesmo.

## As Duas Formas

```mermaid
flowchart LR
    subgraph T["Tabelas"]
      P["pessoa"] --- J["emprego"] --- O["empresa"]
    end
    subgraph D["Documento"]
      X["pessoa { empregos: [ { empresa: 'Acme' } ] }"]
    end
```

No documento, o nome `Acme` se repete em cada perfil. Se ele muda, todos precisam ser achados e alterados. Enquanto a operação roda, ou se ela falha no meio, uns dizem uma coisa e outros dizem outra.

## A Pergunta Que Decide

**Este dado existe sozinho?**

- Um item de pedido não existe sem o pedido. Ponha **dentro**.
- Uma empresa existe sem aquela pessoa, e muitas apontam para ela. Ponha **fora**, e guarde o identificador.

| Relação | Exemplo | Forma |
|---|---|---|
| Um para poucos, sempre lidos juntos | pedido e itens | dentro |
| Um para muitos, sem limite | conversa e mensagens | fora |
| Muitos para muitos | pessoas e empresas | fora |

## A Lista Que Cresce

Pôr as mensagens dentro da conversa parece natural. Em um documento com 100 mil itens (3,5 MB), acrescentar **um** levou 56,9 ms. Em uma tabela, 0,3 ms.

No PostgreSQL, mudar um pedaço regrava o valor inteiro. O MongoDB altera algumas coisas no lugar, mas tem um limite de 16 MB por documento. Nos dois, uma lista sem fim não vai dentro.

## "Sem Esquema" Não Existe

O banco pode não conferir o formato, mas o seu código depende dele. Depois de dois anos há documentos com `phone`, `phones` e `phoneNumber`, e cada leitura precisa conhecer os três.

O esquema está lá de qualquer jeito: conferido na **escrita** (tabelas) ou adivinhado na **leitura** (documentos). Se usar documentos, valide na escrita: o MongoDB tem validação, e o PostgreSQL tem `CHECK`.

## Os Dois Juntos

Você raramente precisa escolher um banco por causa disso. Deixe os campos fixos em colunas, e o que varia em `jsonb`:

```sql
CREATE TABLE product (
  id         bigint PRIMARY KEY,
  name       text NOT NULL,
  price      numeric NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'
);

CREATE INDEX ON product USING gin (attributes);

SELECT id FROM product WHERE attributes @> '{"voltage": 220}';
```

Uma camisa tem tamanho e cor, uma geladeira tem voltagem e litros. O nome e o preço, que todos têm, ficam em colunas, com tipo e regras.

Se você começa a filtrar por um campo do JSON o tempo todo, ou se ele aponta para outra tabela, ele está pedindo para virar coluna.

## Trade-offs

- **Tabelas**: cada fato em um lugar, regras no banco e qualquer pergunta. Precisam juntar para ler.
- **Documentos**: tudo em uma leitura, e flexíveis. Dados repetidos saem do passo.
- **Copiar de propósito** é certo quando a cópia **não** deve mudar: o preço no pedido é o do dia da compra.

## Perguntas de Entrevista

- Por que renomear a empresa é caro em documentos?
- Que dados podem ir dentro de outro?
- O que acontece com uma lista sem limite dentro de um documento?
- Quando repetir dados é a resposta certa?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 3, "Data Models and Query Languages", seção "Relational Versus Document Models"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [MongoDB Manual — Data Modeling: embedded data models vs. references](https://www.mongodb.com/docs/manual/data-modeling/concepts/embedding-vs-references/)
- [PostgreSQL Documentation — JSON Types (json, jsonb, and indexing values inside documents)](https://www.postgresql.org/docs/current/datatype-json.html)
- [E. F. Codd, "A Relational Model of Data for Large Shared Data Banks" (CACM, 1970)](https://dl.acm.org/doi/10.1145/362384.362685)
