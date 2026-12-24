---
version: 1.1
updatedAt: 2026-12-24
title: "Armazenamento Orientado a Colunas para Cargas de Trabalho Analíticas"
description: "A mesma soma em 5 milhões de linhas levou 176 ms no PostgreSQL e 3 ms no DuckDB. Por que guardar por coluna deixa relatórios rápidos, quanto custa ao alterar linhas, e quando o seu banco já basta."
difficulty: Intermediate
readingTime: 5
tags:
  - Armazenamento de Dados
  - OLAP
  - Internals de Banco de Dados
  - Performance
prerequisites:
  - "Operational vs. Analytical Systems: OLTP, OLAP, and Data Warehousing"
related:
  - label: "Operational vs. Analytical Systems: OLTP, OLAP, and Data Warehousing"
    slug: operational-vs-analytical-systems
  - label: "OLTP Storage Engines: B-Trees vs. LSM-Trees"
    slug: oltp-storage-btrees-vs-lsm-trees
---

## Visão Geral

Pus as mesmas 5 milhões de vendas em dois bancos e pedi o total por loja. O PostgreSQL levou **176 ms**. O DuckDB levou **3 ms**, na mesma máquina.

A diferença está em como os dados ficam no disco: o PostgreSQL guarda **por linha**, e o DuckDB **por coluna**. Esta lição mostra por que isso importa tanto, e onde a linha ganha.

Usei o PostgreSQL 18 e o DuckDB 2.0, com uma tabela de 21 colunas, tudo na memória.

## Linha e Coluna

```mermaid
flowchart LR
    subgraph L["Por linha"]
        L1["id 1, dia, loja, qtd, mais 17"]
        L2["id 2, dia, loja, qtd, mais 17"]
    end
    subgraph C["Por coluna"]
        C1["todas as lojas"]
        C2["todas as qtd"]
        C3["as outras, não lidas"]
    end
```

O relatório precisa de 2 das 21 colunas. Por linha, o banco passa pelas 21 para pegar as 2. Por coluna, lê só as duas.

| 5 milhões de linhas | PostgreSQL (linha) | DuckDB (coluna) |
|---|---|---|
| Total por loja | 176 ms | **3 ms** |
| Total de um mês | 75 ms | **1 ms** |
| Tamanho | 641 MB | **172 MB** |
| 1.000 alterações, uma por vez | **197 ms** | 690 ms |

O DuckDB também usou vários processadores ao mesmo tempo. Então a diferença não vem só do formato.

## De Onde Vem a Velocidade

1. **Lê menos**: só as colunas pedidas.
2. **Comprime melhor.** Valores de uma coluna são parecidos. "Loja 7" repetida 1.000 vezes vira "loja 7, 1.000 vezes".
3. **Pula blocos.** Cada bloco guarda o menor e o maior valor. Se o mês pedido não está entre eles, o bloco não é lido. Funciona bem quando os dados estão em ordem de data.
4. **Calcula em lotes**, e não linha por linha.

O terceiro explica o 1 ms: as linhas estavam em ordem de data.

## Onde É Ruim

Mudar uma linha exige mexer em cada coluna, em blocos comprimidos. Por isso as alterações levaram 3,5 vezes o tempo aqui. Nos sistemas da nuvem, com arquivos que nunca mudam, a diferença é muito maior.

Insira **em lotes** de milhares de linhas. Muitas inserções pequenas criam muitos arquivos pequenos, e as leituras ficam lentas.

Ele também não substitui o banco principal: transações, regras de unicidade e muitos usuários alterando coisas pequenas são trabalho da linha.

## As Ferramentas de Costume

| Necessidade | Exemplo |
|---|---|
| Analisar arquivos na sua máquina, ou dentro da aplicação | DuckDB, com Parquet |
| Painéis com muitos usuários e dados chegando o tempo todo | ClickHouse |
| Dados da empresa inteira | BigQuery, Snowflake, Redshift |
| PostgreSQL com alguns relatórios | o que você já tem, mais uma tabela de resumo |

O **Parquet** é o arquivo por coluna mais usado. Tabelas em vários arquivos, com histórico e alterações, usam **Iceberg** ou **Delta** por cima.

## Quando Começar

Não no primeiro relatório lento. Em ordem:

1. Um índice, ou uma tabela de resumo atualizada a cada hora.
2. Uma réplica só para relatórios, para não atrapalhar os usuários.
3. Um banco por coluna, quando os relatórios leem dezenas de milhões de linhas e os dois anteriores não bastam.

Ao chegar no terceiro, os dados passam a viver em dois lugares, e alguém cuida da cópia: veja [CDC](change-data-capture).

## Trade-offs

- **Por coluna**: ótimo para somar muitas linhas, e ruim para alterar poucas.
- **Por linha**: ótimo para abrir e alterar um pedido, e lento em somas grandes.
- **Dois bancos** dão o melhor de cada um, com algum atraso entre eles.

## Perguntas de Entrevista

- Por que a soma de uma coluna lê menos em um banco por coluna?
- Por que uma coluna comprime melhor que uma linha?
- Como a ordem dos dados ajuda a pular blocos?
- O que você tenta antes de adotar um banco separado para relatórios?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Capítulo 4, "Storage and Retrieval", seção "Data Storage for Analytics"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Snowflake Documentation — Micro-partitions & Data Clustering](https://docs.snowflake.com/en/user-guide/tables-clustering-micropartitions)
- [ClickHouse Documentation — Architecture Overview (columnar storage and vectorized query execution)](https://clickhouse.com/docs/development/architecture)
- [Boncz, Zukowski, Nes — "MonetDB/X100: Hyper-Pipelining Query Execution" (CIDR 2005)](https://www.cidrdb.org/cidr2005/papers/P19.pdf)
