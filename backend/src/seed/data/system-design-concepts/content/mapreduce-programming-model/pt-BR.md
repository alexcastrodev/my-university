---
version: 1.1
updatedAt: 2026-12-24
title: O Modelo de Programação MapReduce
description: "Contar 2 milhões de visitas em oito máquinas mandou 2 milhões de pares pela rede. Somando antes de mandar, foram 8.000. A ideia de map, agrupar e reduce, e por que ela continua viva dentro do Spark e do SQL."
difficulty: Intermediate
readingTime: 4
tags:
  - Sistemas Distribuídos
  - Processamento de Dados
  - Processamento em Lote
  - Programação Funcional
prerequisites:
  - label: "Batch Processing in Distributed Systems"
    slug: batch-processing-in-distributed-systems
  - Familiaridade básica com programação funcional (map/reduce/fold)
related:
  - label: "Batch Processing in Distributed Systems"
    slug: batch-processing-in-distributed-systems
---

## Visão Geral

Simulei contar 2 milhões de visitas por página, em oito máquinas. Na versão simples, **2 milhões** de pares viajaram pela rede. Com uma mudança, **8.000**: 250 vezes menos.

MapReduce é uma forma de dividir uma conta entre muitas máquinas. O Google a publicou em 2004, e quase ninguém a escreve direto hoje. Mas o Spark, o BigQuery e o `GROUP BY` de um banco distribuído fazem os mesmos passos por dentro.

## Você Já Conhece

No terminal, as páginas mais visitadas de um log:

```bash
awk '{print $7}' access.log | sort | uniq -c | sort -rn | head -5
```

1. O `awk` pega a página de cada linha: é o **map**.
2. O `sort` coloca as iguais juntas: é o **agrupamento** (*shuffle*).
3. O `uniq -c` conta cada grupo: é o **reduce**.

O MapReduce faz o mesmo com os dados em muitas máquinas:

```mermaid
flowchart LR
    A["Máquina 1: map"] --> N{"Shuffle: cada chave vai para uma máquina"}
    B["Máquina 2: map"] --> N
    N --> C["reduce: /home"]
    N --> D["reduce: /cart"]
```

- **Map** olha um registro por vez, sem conhecer os outros. Então pode rodar em qualquer máquina.
- **Reduce** recebe todos os valores de **uma chave**. Então chaves diferentes podem rodar em máquinas diferentes.
- Você escreve as duas funções. O framework faz o resto, inclusive rodar de novo o que falhou.

## A Parte Cara É o Shuffle

Map e reduce usam a própria máquina. O shuffle usa a rede e o disco. Para diminuí-lo, some em cada máquina **antes** de mandar (*combiner*):

| 2 milhões de visitas, 1.000 páginas, 8 máquinas | Pares na rede |
|---|---|
| Cada visita vira um par | 2.000.000 |
| Somando antes de mandar | **8.000** |

Só funciona para contas que podem ser feitas em partes, como soma, contagem, mínimo e máximo. **A média não pode**:

| | Resultado |
|---|---|
| Média de `10, 20, 30, 100` | 40 |
| Média das médias de `10, 20, 30` e de `100` | **60** |

Mande a soma e a contagem, e divida só no fim. Esse erro é comum em painéis que calculam a média de médias, e o mesmo acontece com percentis.

## Por Que Ninguém Mais Escreve

- **Cada passo grava no disco** antes de o próximo começar. Uma conta com dez passos lê e grava dez vezes.
- **Uma junção é manual**, com dezenas de linhas.
- **O SQL diz o mesmo em uma linha.**

As ferramentas de hoje mantêm a ideia e melhoram a execução: veja [Motores de Dataflow e Junções Distribuídas](dataflow-engines-and-distributed-joins).

## O Que Continua Útil

Quando uma consulta no Spark ou em um data warehouse está lenta, procure o shuffle no plano (`Exchange`, `Shuffle`). As perguntas são as mesmas de 2004:

1. Posso filtrar **antes** do shuffle?
2. Posso somar antes?
3. Uma chave tem muito mais dados que as outras?

## Trade-offs

- **Funções simples, sem estado**, são fáceis de dividir e de repetir.
- **O shuffle** é o preço de qualquer agrupamento em várias máquinas.
- **Em uma máquina**, um `GROUP BY` é mais rápido que tudo isso.

## Perguntas de Entrevista

- O que faz cada passo: map, shuffle e reduce?
- Por que o shuffle é a parte mais cara?
- Por que não se pode calcular a média de médias?
- O que o Spark e o SQL fazem melhor que o MapReduce original?

## Referências

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Capítulo 11, "Batch Processing," seção "Batch Processing Models: MapReduce"
- Jeffrey Dean e Sanjay Ghemawat, ["MapReduce: Simplified Data Processing on Large Clusters"](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/) (OSDI 2004)
- Matei Zaharia et al., ["Resilient Distributed Datasets: A Fault-Tolerant Abstraction for In-Memory Cluster Computing"](https://www.usenix.org/conference/nsdi12/technical-sessions/presentation/zaharia) (NSDI 2012) — o artigo por trás da alternativa em memória do Spark ao MapReduce baseado em disco
- [Apache Spark Documentation — RDD Programming Guide](https://spark.apache.org/docs/latest/rdd-programming-guide.html)
- [Apache Hadoop — MapReduce Tutorial](https://hadoop.apache.org/docs/stable/hadoop-mapreduce-client/hadoop-mapreduce-client-core/MapReduceTutorial.html)
