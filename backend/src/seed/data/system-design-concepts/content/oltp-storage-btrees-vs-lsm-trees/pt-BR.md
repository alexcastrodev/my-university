---
version: 1.1
updatedAt: 2026-12-24
title: "Motores de Armazenamento OLTP: B-Trees vs. LSM-Trees"
description: "Para guardar 157 MB de dados com chaves aleatórias, a B-tree gravou 18 GB no disco e a árvore LSM 1,3 GB. Como cada uma guarda os dados, por que a ordem da chave muda tudo, e qual o seu banco usa."
difficulty: Intermediate
readingTime: 6
tags:
  - Armazenamento de Dados
  - Internals de Banco de Dados
  - Indexação
  - Performance
prerequisites:
  - Conceitos básicos de indexação de banco de dados
related:
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: Column-Oriented Storage for Analytics
    slug: column-oriented-storage-for-analytics
---

## Visão Geral

Gravei o mesmo 1,5 milhão de registros pequenos em dois bancos. Eles somam 157 MB. Um gravou **1,3 GB** no disco e levou 5 segundos. O outro gravou **18 GB** e levou 71 segundos.

O primeiro usa uma **árvore LSM**, e o segundo uma **B-tree**. Quase todo banco usa uma das duas. Esta lição mostra como funcionam e quando a diferença aparece.

Usei o LevelDB (LSM) e o SQLite (B-tree) dentro do Node.js 24, com 1 GB de memória.

## A B-Tree: Cada Coisa no Seu Lugar

Os dados ficam em **páginas** de tamanho fixo, na ordem da chave. Para achar uma chave, desça da raiz até a página certa, em 3 ou 4 passos.

Para gravar, ache a página e altere ali. Mudar 100 bytes exige gravar a **página inteira**, de 4 a 16 KB. Antes, a mudança vai para um log, para sobreviver a uma queda.

PostgreSQL, MySQL, SQLite, Oracle e SQL Server usam essa.

## A Árvore LSM: Grave Agora, Organize Depois

```mermaid
flowchart LR
    W["Gravar"] --> M["Memória, em ordem"]
    M -->|"cheia"| F1["Arquivo novo"]
    F1 -->|"juntar, em segundo plano"| F2["Arquivos maiores"]
    R["Ler"] --> M
    R --> F1
    R --> F2
```

1. A escrita vai para a memória e para um log.
2. Quando a memória enche, vira um arquivo em ordem, que nunca mais muda.
3. Em segundo plano, os arquivos são juntados, e as versões antigas saem. Isso se chama **compactação**.

Uma leitura pode precisar olhar vários arquivos. Um **filtro de Bloom** em cada arquivo diz "não está aqui" sem abri-lo.

RocksDB, Cassandra, ScyllaDB e HBase usam essa.

## O Resultado

| 1,5 milhão de registros | LSM | B-tree |
|---|---|---|
| Gravar, com chaves aleatórias | **5 s** | 71 s |
| Gravado no disco | **1,3 GB** | 18 GB |
| Tamanho final | 170 MB | 194 MB |
| Ler uma chave, mediana | 0,001 ms | 0,003 ms |
| Ler 100 mil em ordem | 81 ms | 64 ms |

Os tempos de leitura são parecidos porque tudo cabe na memória. Com dados maiores que a memória, a B-tree tende a ganhar na leitura. Não medi esse caso.

Gravar muitas vezes o mesmo dado também gasta o SSD. Isso se chama **amplificação de escrita**: aqui, 8 vezes contra 117.

## A Ordem da Chave Muda Tudo

Repeti o teste da B-tree, mudando só as chaves de aleatórias para **crescentes**:

| B-tree | Chaves aleatórias | Chaves crescentes |
|---|---|---|
| Tempo | 71 s | **3,7 s** |
| Gravado no disco | 18 GB | **0,4 GB** |

Com chaves crescentes, as novas vão sempre para a última página. Com aleatórias, cada uma altera uma página diferente.

Então, antes de trocar de banco, troque a chave: use `bigint` ou [UUID v7](distributed-id-generation) no lugar de UUID v4.

## Qual Escolher

Você quase nunca escolhe direto: vem com o banco.

| Situação | Tende a ser melhor |
|---|---|
| Aplicação comum, com leituras e transações | B-tree |
| Muitas escritas com chaves fora de ordem: eventos, métricas, mensagens | LSM |
| O tempo de cada leitura precisa ser previsível | B-tree |

Em uma LSM, acompanhe a compactação. Se as escritas chegam mais rápido do que ela consegue organizar, as leituras ficam mais lentas, e o banco começa a segurar as escritas.

## Cada Índice É Outra Árvore

Criar um índice é criar mais uma árvore, que cada escrita também atualiza. Crie os que suas consultas usam, e apague os outros.

Um índice com todas as colunas da consulta evita ir à tabela: no PostgreSQL, `CREATE INDEX ... INCLUDE (...)`.

## Trade-offs

- **B-tree**: leitura previsível, e escrita aleatória cara.
- **LSM**: escrita barata, e trabalho em segundo plano que disputa com suas consultas.
- **Meu teste é de um caso.** Meça com seus dados e com um volume maior que a memória.

## Perguntas de Entrevista

- Por que uma B-tree grava 18 GB para guardar 157 MB?
- Como uma árvore LSM consegue gravar tão pouco?
- Para que serve um filtro de Bloom em uma árvore LSM?
- Por que o UUID v4 prejudica uma B-tree?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 4, "Storage and Retrieval", seção "Storage and Indexing for OLTP"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [RocksDB Wiki — Leveled Compaction and the LSM-tree structure](https://github.com/facebook/rocksdb/wiki/Leveled-Compaction)
- [Documentação do PostgreSQL — B-Tree Indexes (estrutura interna e implementação)](https://www.postgresql.org/docs/current/btree.html)
- [ScyllaDB Engineering — Compaction Series: Size-Tiered Compaction (trade-offs de amplificação de escrita, leitura e espaço)](https://www.scylladb.com/2018/01/17/compaction-series-space-amplification/)
