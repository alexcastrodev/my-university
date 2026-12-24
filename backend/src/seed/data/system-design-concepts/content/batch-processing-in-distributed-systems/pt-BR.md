---
version: 1.1
updatedAt: 2026-12-24
title: Processamento em Lote em Sistemas Distribuídos
description: "Rodei o mesmo trabalho diário duas vezes e o total dobrou. Como escrever um trabalho que pode ser repetido, por que repetir uma tarefa é melhor que repetir tudo, e quando um cluster grande não é necessário."
difficulty: Intermediate
readingTime: 5
tags:
  - Sistemas Distribuídos
  - Processamento de Dados
  - Escalabilidade
  - Tolerância a Falhas
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - Familiaridade básica com sistemas distribuídos
  - Noções básicas de pipes de linha de comando Unix
related:
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: Consensus and Coordination Services
    slug: consensus-and-coordination-services
  - label: Object Storage and the Direct-Upload Pattern
    slug: object-storage-and-direct-upload
  - label: Horizontal vs. Vertical Scaling
    slug: horizontal-vs-vertical-scaling
---

## Visão Geral

Um trabalho soma as vendas do dia e grava o total. Ele falhou no fim, e alguém rodou de novo. O total de 1.000 virou **2.000**.

Processamento em lote é ler muitos dados que já estão lá, calcular, e gravar um resultado. Relatórios, faturas e treino de modelos funcionam assim. Ninguém espera a resposta em segundos, mas o trabalho **vai** falhar algum dia, e precisa poder rodar de novo.

Fiz os testes com o PostgreSQL 18. Os números de falha são calculados.

## A Regra Principal: Substituir, e Não Acrescentar

| O trabalho grava com | Depois de rodar duas vezes |
|---|---|
| `INSERT` | 2.000 |
| Apagar o dia e inserir, em uma transação | **1.000** |

```sql
BEGIN;
DELETE FROM daily_total WHERE day = '2026-12-23';
INSERT INTO daily_total
SELECT sold_at::date, sum(amount) FROM sales
WHERE sold_at >= '2026-12-23' AND sold_at < '2026-12-24'
GROUP BY 1;
COMMIT;
```

Com arquivos, a mesma ideia: grave em uma pasta nova e, no fim, troque pela antiga. Quem lê nunca vê metade do resultado.

Três hábitos ajudam:

- **Não altere a entrada.** Com ela intacta, um erro no código se resolve corrigindo e rodando de novo.
- **Receba o dia como parâmetro.** Com `now()` dentro, rodar hoje o trabalho de ontem dá outro resultado.
- **Guarde o resultado anterior** por algum tempo, para poder voltar.

## Dividir o Trabalho

```mermaid
flowchart LR
    I["Entrada, em partes"] --> T1["Tarefa 1"]
    I --> T2["Tarefa 2: falhou"]
    I --> T3["Tarefa 3"]
    T2 -->|"só esta de novo"| T2B["Tarefa 2, em outra máquina"]
    T1 --> O["Resultado"]
    T2B --> O
    T3 --> O
```

Trabalhos grandes são divididos em tarefas, em muitas máquinas. Com muitas máquinas, alguma falha é quase certa. Suponha que cada tarefa falhe 1 vez em 1.000:

| Tarefas | Trabalho inteiro sem nenhuma falha | Se uma falha repete tudo | Se repete só a tarefa |
|---|---|---|---|
| 1.000 | 36,8% | 2,7 vezes o trabalho | 1,001 vez |
| 5.000 | 0,7% | **149 vezes** | 1,001 vez |

Então as ferramentas repetem **uma tarefa**. Isso só funciona porque a entrada não muda e a tarefa não tem efeitos fora dela. Uma tarefa que manda e-mails vai mandá-los duas vezes: coloque o envio em uma fila, com uma chave que evita repetição.

## Uma Máquina Pode Bastar

Muitos trabalhos de "big data" cabem em um notebook. Em ordem:

1. SQL no seu próprio banco, em um horário com poucos usuários, ou em uma réplica.
2. DuckDB em uma máquina, lendo arquivos Parquet: veja [Armazenamento por Coluna](column-oriented-storage-for-analytics).
3. O data warehouse da nuvem (BigQuery, Snowflake).
4. Spark, quando os dados não cabem nos anteriores ou a conta não é SQL.

## Agendar

O `cron` basta para um trabalho. Quando um depende de outro, use um orquestrador, como Airflow ou Dagster: ele conhece a ordem, repete o que falhou e mostra onde parou.

Duas coisas que todos esquecem:

- **Avise quando ele não rodou.** Um trabalho que não começou não gera erro. Acompanhe a idade do último resultado.
- **Não deixe dois rodarem juntos.** Use uma trava, ou `concurrencyPolicy: Forbid` no `CronJob` do Kubernetes.

## Lote ou Fluxo

| | Lote | [Fluxo](stream-processing-time-and-windows) |
|---|---|---|
| Resultado | horas depois | segundos depois |
| Corrigir um erro | rodar de novo | mais difícil |
| Dado que chega atrasado | já chegou | precisa de uma regra |

Comece com lote. Um trabalho a cada 15 minutos resolve muitos casos chamados de "tempo real".

## Trade-offs

- **Recalcular tudo** é simples e seguro, e custa mais máquina.
- **Calcular só a parte nova** é barato, e exige cuidado com o que chega atrasado.
- **Um cluster** processa muito mais, e acrescenta rede, máquinas e pessoas para cuidar dele.

## Perguntas de Entrevista

- Como escrever um trabalho que pode rodar duas vezes sem erro?
- Por que a data deve ser um parâmetro, e não `now()`?
- Por que as ferramentas repetem uma tarefa e não o trabalho inteiro?
- Como descobrir que um trabalho não rodou?

## Referências

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Capítulo 11, "Batch Processing", seção "Batch Processing in Distributed Systems"
- Jeffrey Dean e Sanjay Ghemawat, ["MapReduce: Simplified Data Processing on Large Clusters"](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/) (OSDI 2004)
- [Apache Spark Documentation — Cluster Mode Overview](https://spark.apache.org/docs/latest/cluster-overview.html) (opções de gerenciador de recursos, incluindo YARN e Kubernetes)
- [Kubernetes Documentation — Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/job/)
- Pinterest Engineering — ["Next Gen Data Processing at Massive Scale At Pinterest With Moka (Part 1 of 2)"](https://medium.com/pinterest-engineering/next-gen-data-processing-at-massive-scale-at-pinterest-with-moka-part-1-of-2-39a36d5e82c4)
