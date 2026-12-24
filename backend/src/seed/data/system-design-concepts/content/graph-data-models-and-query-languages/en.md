---
version: 1.1
updatedAt: 2026-12-24
title: "Graph Data Models and Query Languages"
description: "In PostgreSQL, friends of friends of friends took 2.5 ms among 4 million connections. One more step, 61 ms and more than half of the network. When a graph database is worth it, and how to not fall into a circle."
difficulty: Intermediate
readingTime: 5
tags:
  - Data Modeling
  - Graph Databases
  - Query Languages
  - NoSQL
prerequisites:
  - "Relational vs. Document Data Models"
related:
  - label: "Relational vs. Document Data Models"
    slug: relational-vs-document-data-models
  - label: Polyglot Persistence
    slug: polyglot-persistence
---

## Overview

"Relationships? Then you need a graph database." I tested first in PostgreSQL 18: 200 thousand people, each following 20, with 4 million connections. Whom does person 1 reach?

| Steps | People reached | Time |
|---|---|---|
| 1 | 20 | 0.3 ms |
| 2 | 417 | 0.3 ms |
| 3 | 8,197 | 2.5 ms |
| 4 | **111,806** | **60.9 ms** |

Up to three steps it is as fast as any query. In the fourth, the answer is already more than half of the network. The difficulty is not the database: it is that the number of paths multiplies by 20 at each step.

## A Graph in a Table

A graph has **points** (people) and **connections** (follows). It is a table with two columns:

```sql
CREATE TABLE follow (a int, b int, PRIMARY KEY (a, b));
CREATE INDEX ON follow (b);
```

The key answers "whom does A follow?". The second index, "who follows B?". Without it, half of the questions read the whole table.

To walk several steps, a recursive query:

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

## The Circle

Ana follows Bia, who follows Carlos, who follows Ana. A query that walks without memory goes around forever. In a test with these three connections:

| | Result |
|---|---|
| `UNION ALL`, without a limit | does not finish; I interrupted it after 2 s |
| `UNION`, without a limit | 3 people |

`UNION` discards repeated rows, so it stops when it does not find anybody new. But, if the row carries the number of steps, `(ana, 0)` and `(ana, 3)` are different and the circle returns. Therefore, **always put a limit** on the steps.

PostgreSQL also has the `CYCLE` clause, which detects this for you.

## What a Graph Database Offers

In Neo4j, with the Cypher language, the drawing of the path is the query:

`MATCH (a:Person {id: 1})-[:FOLLOWS*1..3]->(b) RETURN DISTINCT b`

```mermaid
flowchart LR
    A(("Ana")) -->|"FOLLOWS"| B(("Bia"))
    B -->|"WORKS_AT"| E(("Acme"))
    C(("Carlos")) -->|"WORKS_AT"| E
    A -->|"MARRIED_TO"| C
```

The advantage appears when the question mixes **many types** of connection and the path does not have a known size: "how is this account linked to one that has already committed fraud, by telephone, address, card or device?". In SQL this becomes a page of code.

There are also ready algorithms: shortest path, communities, importance. SQL received a standard for graphs in 2023 (SQL/PGQ), and databases are adopting it little by little.

## When to Use Each One

| Question | Use |
|---|---|
| Friends in common, category tree, organization chart | the database you already have |
| Up to 3 or 4 steps, one type of connection | the database you already have |
| Fraud, permissions with many rules, knowledge networks | consider a graph database |
| The whole network at once, such as PageRank | processing in batches |

The market uses graph databases little, compared with PostgreSQL. A second database brings a copy to synchronize, a backup and people who know how to operate it.

**GraphQL is not this.** It is a language for APIs, and works on any database.

## Trade-offs

- **SQL**: one database, transactions and everybody knows it. Long and varied paths become difficult to read.
- **Graph**: clear questions about paths, and one more system.
- **Popular people** weigh in both: passing through somebody with 10 million followers opens 10 million paths.

## Interview Questions

- Why does the fourth step cost so much more than the third?
- What is the second index for?
- How does a recursive query enter an endless circle?
- What question justifies a graph database?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 3, "Data Models and Query Languages", section "Graph-Like Data Models"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Neo4j Cypher Manual — Introduction to the Cypher query language](https://neo4j.com/docs/cypher-manual/current/introduction/)
- [W3C — SPARQL 1.1 Query Language (W3C Recommendation)](https://www.w3.org/TR/sparql11-query/)
- [GraphQL.org FAQ — "Is GraphQL a database language like SQL?"](https://graphql.org/faq/getting-started/)
