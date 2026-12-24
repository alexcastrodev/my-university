---
version: 1.1
updatedAt: 2026-12-24
title: Persistência Poliglota
description: "O PostgreSQL leu 46 mil sessões por segundo, e o Redis 157 mil. Antes de ter cinco bancos, veja até onde um vai, e quanto cada banco novo custa em cópias, falhas e backup."
difficulty: Intermediate
readingTime: 5
tags:
  - Bancos de Dados
  - Modelagem de Dados
  - Escalabilidade
  - Fundamentos
prerequisites:
  - SQL básico e modelagem relacional
  - O que é um key-value store
related:
  - CAP Theorem
  - Caching Strategies and CDNs
  - Consistent Hashing
  - The Cassandra Query Language: Keyspaces, Tables, and CQL Types
  - HBase's Data Model, CRUD, and Table Administration
  - The Property Graph Model and Cypher CRUD Basics
---

## Visão Geral

*Persistência poliglota* é usar um banco diferente para cada tipo de dado. A ideia é boa, e o erro comum é começar com cinco.

Li sessões por chave, com 20 conexões ao mesmo tempo:

| | Por segundo | Os 1% mais lentos |
|---|---|---|
| PostgreSQL 18 | 46.647 | 0,95 ms |
| Redis 8 | **157.536** | 0,25 ms |

O Redis é 3 vezes mais rápido. E 46 mil por segundo é mais do que a grande maioria dos sistemas vai precisar. A pergunta certa não é "qual é o mais rápido?". É "**o que eu já tenho resolve?**".

## O Que Cada Um Faz Melhor

| Tipo | Exemplos | Para quê | O que faz mal |
|---|---|---|---|
| Relacional | PostgreSQL, MySQL | pedidos, dinheiro, usuários | alguns extremos de volume |
| Chave e valor | Redis, Valkey | cache, sessão, contadores | perguntas sobre o conteúdo |
| Documentos | MongoDB | registros de formatos variados | dados compartilhados entre muitos |
| Busca | Elasticsearch, OpenSearch | texto, relevância, filtros | ser a fonte da verdade |
| Colunas | ClickHouse, BigQuery | relatórios sobre bilhões | alterar uma linha |
| Objetos | S3, R2 | fotos, vídeos, backups | buscar pelo conteúdo |

## Até Onde Vai o PostgreSQL

| Necessidade | No PostgreSQL | Mude quando |
|---|---|---|
| Campos variados | `jsonb` | |
| Busca de texto | `tsvector`, `pg_trgm` | a relevância for o produto |
| Busca por significado | `pgvector` | centenas de milhões de vetores |
| Fila de tarefas | `FOR UPDATE SKIP LOCKED` | dezenas de milhares por segundo |
| Cache | tabela `UNLOGGED` | o banco for o gargalo |
| Distância | PostGIS | |

Arquivos são a exceção: ponha no [armazenamento de objetos](object-storage-and-direct-upload) desde o começo.

## Quanto Custa o Segundo

```mermaid
flowchart LR
    A["Aplicação"] --> P[("PostgreSQL: a verdade")]
    P -->|"log de mudanças"| E[("Busca")]
    P -->|"log de mudanças"| R[("Cache")]
```

**As cópias divergem.** Gravar nos dois pelo mesmo código deixou 283 de 1.000 produtos diferentes, em um teste de [outra lição](unbundling-the-database-and-dataflow), sem falha nenhuma. Escolha **uma fonte**, e alimente os outros pelo log de mudanças.

**Não há transação entre eles.** O pedido existe em um, e ainda não existe no outro. A tela precisa conviver com isso.

**A disponibilidade se multiplica.** Se uma operação precisa de três bancos com 99,9% cada, ela tem 99,7%. Pergunte de cada um: se ele cair, a aplicação para ou perde uma função?

**O backup não é o mesmo.** Restaurar dois bancos para "ontem, 10h" dá dois momentos um pouco diferentes. As cópias devem poder ser **refeitas** a partir da fonte, e aí só ela precisa de um backup perfeito.

E há atualizações, senhas, monitoramento e alguém que entenda de cada um às 3 da manhã.

## Como Decidir

1. **Meça** o problema no banco atual. Um índice resolve a maioria.
2. **Escreva o limite** que justifica a mudança: "quando a busca passar de 200 ms no pico".
3. **Adicione um**, para **uma** função.
4. **Defina o que acontece quando ele cair**, e teste: veja [Engenharia do Caos](chaos-engineering).

## Trade-offs

- **Um banco**: transações, um backup e menos para aprender. Algumas funções ficam medianas.
- **Vários**: cada um excelente na sua função, e o trabalho de mantê-los iguais é seu.
- **Serviços gerenciados pela nuvem** reduzem a operação, e não as diferenças entre as cópias.

## Perguntas de Entrevista

- Por que ter uma única fonte da verdade?
- O que pode acontecer entre gravar no banco e gravar na busca?
- Como restaurar o backup de dois bancos para o mesmo momento?
- Que limite faria você sair do PostgreSQL para busca de texto?

## Referências

- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly, 2ª Edição) — Capítulo 2, "Data Models and Query Languages"
- Luc Perkins, Eric Redmond, e Jim R. Wilson, [*Seven Databases in Seven Weeks*](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) (Pragmatic Bookshelf, 2ª Edição, 2018) — Capítulo 9, "Wrapping Up" ("Genres Redux")
- [AWS — Amazon S3 vs. Amazon RDS: When to Use Which](https://aws.amazon.com/products/storage/)
- [MongoDB — Relational vs. Document Databases](https://www.mongodb.com/resources/compare/relational-vs-non-relational-databases)
- [Martin Fowler — Polyglot Persistence](https://martinfowler.com/bliki/PolyglotPersistence.html)
