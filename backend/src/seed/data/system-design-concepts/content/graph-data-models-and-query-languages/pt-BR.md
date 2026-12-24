---
version: 1.1
updatedAt: 2026-12-24
title: "Modelos de Dados em Grafo e Linguagens de Consulta"
description: "No PostgreSQL, amigos de amigos de amigos levaram 2,5 ms entre 4 milhões de ligações. Mais um passo, 61 ms e mais da metade da rede. Quando um banco de grafos vale a pena, e como não cair em um círculo."
difficulty: Intermediate
readingTime: 5
tags:
  - Modelagem de Dados
  - Bancos de Dados em Grafo
  - Linguagens de Consulta
  - NoSQL
prerequisites:
  - "Relational vs. Document Data Models"
related:
  - label: "Relational vs. Document Data Models"
    slug: relational-vs-document-data-models
  - label: Polyglot Persistence
    slug: polyglot-persistence
---

## Visão Geral

"Relacionamentos? Então você precisa de um banco de grafos." Testei primeiro no PostgreSQL 18: 200 mil pessoas, cada uma seguindo 20, com 4 milhões de ligações. Quem a pessoa 1 alcança?

| Passos | Pessoas alcançadas | Tempo |
|---|---|---|
| 1 | 20 | 0,3 ms |
| 2 | 417 | 0,3 ms |
| 3 | 8.197 | 2,5 ms |
| 4 | **111.806** | **60,9 ms** |

Até três passos é tão rápido quanto qualquer consulta. No quarto, a resposta já é mais da metade da rede. A dificuldade não é o banco: é que o número de caminhos se multiplica por 20 a cada passo.

## Um Grafo em uma Tabela

Um grafo tem **pontos** (pessoas) e **ligações** (segue). É uma tabela com duas colunas:

```sql
CREATE TABLE follow (a int, b int, PRIMARY KEY (a, b));
CREATE INDEX ON follow (b);
```

A chave responde "quem a A segue?". O segundo índice, "quem segue a B?". Sem ele, metade das perguntas lê a tabela inteira.

Para andar vários passos, uma consulta recursiva:

```sql
WITH RECURSIVE reach (person, steps) AS (
  SELECT 1, 0
  UNION
  SELECT f.b, r.steps + 1
  FROM reach r
  JOIN follow f ON f.a = r.person
  WHERE r.steps < 3
)
SELECT person, min(steps) AS steps
FROM reach
GROUP BY person;
```

## O Círculo

Ana segue Bia, que segue Carlos, que segue Ana. Uma consulta que anda sem memória dá voltas para sempre. Em um teste com essas três ligações:

| | Resultado |
|---|---|
| `UNION ALL`, sem limite | não termina; interrompi depois de 2 s |
| `UNION`, sem limite | 3 pessoas |

O `UNION` descarta linhas repetidas, então para quando não acha ninguém novo. Mas, se a linha carrega o número de passos, `(ana, 0)` e `(ana, 3)` são diferentes e o círculo volta. Portanto, **ponha sempre um limite** nos passos.

O PostgreSQL também tem a cláusula `CYCLE`, que detecta isso para você.

## O Que um Banco de Grafos Oferece

No Neo4j, com a linguagem Cypher, o desenho do caminho é a consulta:

`MATCH (a:Person {id: 1})-[:FOLLOWS*1..3]->(b) RETURN DISTINCT b`

```mermaid
flowchart LR
    A(("Ana")) -->|"FOLLOWS"| B(("Bia"))
    B -->|"WORKS_AT"| E(("Acme"))
    C(("Carlos")) -->|"WORKS_AT"| E
    A -->|"MARRIED_TO"| C
```

A vantagem aparece quando a pergunta mistura **muitos tipos** de ligação e o caminho não tem um tamanho conhecido: "como esta conta se liga a uma que já fraudou, por telefone, endereço, cartão ou aparelho?". Em SQL isso vira uma página de código.

Há também algoritmos prontos: menor caminho, comunidades, importância. O SQL recebeu um padrão para grafos em 2023 (SQL/PGQ), e os bancos estão adotando aos poucos.

## Quando Usar Cada Um

| Pergunta | Use |
|---|---|
| Amigos em comum, árvore de categorias, organograma | o banco que você já tem |
| Até 3 ou 4 passos, um tipo de ligação | o banco que você já tem |
| Fraude, permissões com muitas regras, redes de conhecimento | considere um banco de grafos |
| A rede inteira de uma vez, como PageRank | processamento em lote |

O mercado usa pouco os bancos de grafos, comparado ao PostgreSQL. Um segundo banco traz uma cópia para sincronizar, um backup e gente que saiba operar.

**GraphQL não é isso.** É uma linguagem para APIs, e funciona sobre qualquer banco.

## Trade-offs

- **SQL**: um banco, transações e todo mundo conhece. Caminhos longos e variados ficam difíceis de ler.
- **Grafo**: perguntas claras sobre caminhos, e mais um sistema.
- **Pessoas populares** pesam nos dois: passar por alguém com 10 milhões de seguidores abre 10 milhões de caminhos.

## Perguntas de Entrevista

- Por que o quarto passo custa tão mais que o terceiro?
- Para que serve o segundo índice?
- Como uma consulta recursiva entra em um círculo sem fim?
- Que pergunta justifica um banco de grafos?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Capítulo 3, "Data Models and Query Languages", seção "Graph-Like Data Models"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Neo4j Cypher Manual — Introduction to the Cypher query language](https://neo4j.com/docs/cypher-manual/current/introduction/)
- [W3C — SPARQL 1.1 Query Language (W3C Recommendation)](https://www.w3.org/TR/sparql11-query/)
- [GraphQL.org FAQ — "Is GraphQL a database language like SQL?"](https://graphql.org/faq/getting-started/)
