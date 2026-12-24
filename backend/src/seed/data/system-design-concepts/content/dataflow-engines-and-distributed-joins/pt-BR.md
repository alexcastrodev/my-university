---
version: 1.1
updatedAt: 2026-12-24
title: "Dataflow Engines e Joins Distribuídos"
description: "Juntar 1 milhão de vendas com 1.000 produtos moveu 1 milhão de linhas. Copiar a tabela pequena moveu 8.000. Como o Spark e parecidos juntam tabelas, e o que fazer quando uma chave tem 40% dos dados."
difficulty: Advanced
readingTime: 5
tags:
  - Processamento em Batch
  - Sistemas Distribuídos
  - Engenharia de Dados
  - Otimização de Consultas
prerequisites:
  - MapReduce Programming Model
related:
  - label: "The MapReduce Programming Model"
    slug: mapreduce-programming-model
  - label: "Batch Processing in Distributed Systems"
    slug: batch-processing-in-distributed-systems
  - label: "Column-Oriented Storage for Analytical Workloads"
    slug: column-oriented-storage-for-analytics
  - label: "Sharding Strategies, Rebalancing, and Secondary Indexes"
    slug: sharding-strategies-rebalancing-and-secondary-indexes
---

## Visão Geral

Tenho 1 milhão de vendas divididas entre oito máquinas e uma tabela de 1.000 produtos. Para juntá-las, posso mover as vendas até cada uma encontrar seu produto: **1.001.000 linhas** pela rede. Ou copiar a tabela inteira de produtos para cada máquina: **8.000 linhas**.

O resultado é o mesmo. Esta lição mostra como ferramentas como Spark, Trino e BigQuery executam uma consulta, e como perceber quando escolheram mal.

Os números são de uma simulação com oito máquinas.

## Dos Passos a um Plano

O [MapReduce](mapreduce-programming-model) gravava tudo no disco a cada passo. As ferramentas de hoje veem a **consulta inteira** antes de começar e montam um plano:

```mermaid
flowchart LR
    A["Ler vendas"] --> F["Filtrar o mês"]
    B["Ler produtos"] --> J{"Juntar"}
    F --> J
    J --> G["Total por categoria"]
    G --> W["Gravar"]
```

O que isso permite:

- Passos que não trocam dados rodam juntos, na memória.
- O filtro vai para antes da junção.
- Só as colunas necessárias são lidas.
- Se uma máquina morre, só a parte dela é calculada de novo.

## Duas Formas de Juntar

**Copiar a pequena** (*broadcast join*). Cada máquina recebe a tabela pequena completa e junta com a parte que já tem. A grande não se move.

**Trocar as duas** (*shuffle join*). As linhas das duas são enviadas pela chave, e as de mesma chave se encontram na mesma máquina. Funciona com qualquer tamanho, e é caro.

| 1 milhão de vendas, 1.000 produtos | Linhas que viajam |
|---|---|
| Trocar as duas | 1.001.000 |
| Copiar a pequena | **8.000** |

A ferramenta escolhe pelo tamanho que ela **estima**. No Spark, ela copia tabelas de até 10 MB por padrão. Se a estimativa estiver errada, você pode indicar: `/*+ BROADCAST(products) */`.

Copiar uma tabela que não cabe na memória de cada máquina derruba o trabalho com erro de memória.

## Uma Chave com Dados Demais

Na troca, cada chave vai para uma máquina. Na simulação, um cliente tinha 40% das vendas:

| | Maior parte, de 8 |
|---|---|
| Troca comum | **47,5%** |
| Chave grande dividida em 8 | 12,6% |

Sete máquinas terminam e esperam uma. O sinal é claro: **o trabalho fica em 99%** por muito tempo.

O que fazer, em ordem:

1. **Veja qual é a chave.** Muitas vezes é `null`, ou um cliente "desconhecido". Filtre antes, ou trate separado.
2. **Copie a tabela pequena**, se couber. Sem troca não há desequilíbrio.
3. **Deixe a ferramenta resolver.** O Spark divide partes grandes sozinho (`spark.sql.adaptive.enabled`, ligado por padrão desde a 3.2).
4. **Divida a chave** (*salting*): junte um número de 0 a 7 à chave do lado grande, e repita cada linha do lado pequeno 8 vezes, uma para cada número.

## Antes de Comprar Mais Máquinas

- **Filtre e escolha colunas cedo.** `SELECT *` move o que ninguém usa.
- **Olhe o plano** (`EXPLAIN`): conte as trocas (`Exchange`).
- **Divida os arquivos por data**, para o filtro ler só alguns.
- **Evite milhares de arquivos pequenos.** Abrir cada um custa tempo.
- **Tente em uma máquina.** Para algumas dezenas de GB, o [DuckDB](column-oriented-storage-for-analytics) costuma ser mais simples.

## Trade-offs

- **Copiar a pequena** é o mais rápido, e depende de caber na memória.
- **Trocar as duas** sempre funciona, e sofre com chaves grandes.
- **Mais máquinas** não resolvem uma chave desequilibrada: sete esperam do mesmo jeito.

## Perguntas de Entrevista

- Quando o motor copia uma tabela em vez de trocar as duas?
- O que indica um trabalho parado em 99%?
- Como dividir uma chave resolve o desequilíbrio, e qual é o custo?
- Por que ver a consulta inteira ajuda a execução?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Capítulo 11, "Batch Processing", seções "Dataflow Engines", "Shuffling Data", "Joins and Grouping", "Query Languages", "DataFrames" e "Batch Use Cases"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Zaharia et al. — "Resilient Distributed Datasets: A Fault-Tolerant Abstraction for In-Memory Cluster Computing" (NSDI 2012)](https://www.usenix.org/conference/nsdi12/technical-sessions/presentation/zaharia)
- [Apache Spark Documentation — "Performance Tuning", join strategy hints and automatic broadcast joins](https://spark.apache.org/docs/latest/sql-performance-tuning.html)
- [Apache Flink Documentation — "Execution Mode (Batch/Streaming)"](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/execution_mode/)
- [Data Dynamics — "Conquering PySpark Data Skew: Rescuing Jobs Stuck at 99%"](https://www.data-dynamics.io/en/blog/pyspark-data-skew)
