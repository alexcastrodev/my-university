---
version: 1.1
updatedAt: 2026-12-24
title: "Agregação de Eventos de Cliques em Anúncios"
description: "Contando por minuto, 5 milhões de cliques foram de 433 MB para 64 MB, e o top 10 de uma hora de 57 para 12 ms. Contar cliques que viram fatura: repetidos, atrasados, recalculados e explicados ao cliente."
difficulty: Advanced
readingTime: 5
tags: [Processamento em Lote, Processamento de Streams, Modelagem de Dados, Escalabilidade]
prerequisites: ["The MapReduce Programming Model", "Message Brokers: Queues vs. Log-Based Streaming"]
related:
  - {label: "The MapReduce Programming Model", slug: mapreduce-programming-model}
  - {label: "Batch Processing in Distributed Systems", slug: batch-processing-in-distributed-systems}
  - {label: "Message Brokers: Queues vs. Log-Based Streaming", slug: message-brokers-queues-vs-logs}
---

## Visão Geral

Um cliente paga por cada clique em um anúncio. O sistema precisa mostrar os cliques quase na hora, e cobrar o valor certo no fim do mês. São duas necessidades diferentes, e é um erro resolver as duas com o mesmo número.

Pus 5 milhões de cliques de um dia no PostgreSQL 18, para cerca de mil anúncios:

| | Cada clique | Contagem por minuto |
|---|---|---|
| Espaço | 433 MB | **64 MB** |
| Linhas | 5.000.000 | 1.118.861 |
| Top 10 de uma hora | 57,3 ms | **12,4 ms** |

A contagem é menor e mais rápida. Mas quem guarda só a contagem não consegue recalcular nada. Esta lição mostra como usar as duas.

## A Conta

1 bilhão de cliques por dia são cerca de 11.600 por segundo, com picos de 50 mil. Com 100 bytes cada, 100 GB por dia.

Com 5 milhões por dia, como no meu teste, são 58 por segundo. Um PostgreSQL basta, e você pode pular a fila.

## O Projeto

```mermaid
flowchart LR
    C["Clique"] --> S["Servidor: registrar e redirecionar"]
    S --> K["Kafka"]
    K --> R[("Cliques brutos, em arquivos")]
    K --> A["Contar por minuto"]
    A --> D[("Contagens")]
    R -->|"todo dia, recalcular"| D
    D --> P["Painel"]
    D --> F["Fatura"]
```

- **Os cliques brutos** são a verdade. Nunca são alterados.
- **A contagem rápida** alimenta o painel, alguns segundos depois.
- **O recálculo diário** corrige a contagem, e só depois dele a fatura é feita.

## Contar

```sql
CREATE TABLE click_minute (
  ad_id   bigint,
  minute  timestamptz,
  clicks  bigint NOT NULL,
  PRIMARY KEY (ad_id, minute)
);

INSERT INTO click_minute
SELECT ad_id, date_trunc('minute', at), count(DISTINCT click_id)
FROM click
WHERE at >= '2026-12-24 10:00' AND at < '2026-12-24 11:00'
GROUP BY 1, 2
ON CONFLICT (ad_id, minute) DO UPDATE SET clicks = EXCLUDED.clicks;
```

Dois detalhes:

- **`count(DISTINCT click_id)`**: o mesmo clique pode chegar duas vezes. O identificador é criado no momento do clique.
- **`clicks = EXCLUDED.clicks`**: substitui, e não soma. Você pode rodar a mesma hora dez vezes, e o resultado é o mesmo.

## Atrasados e Repetidos

Um celular sem sinal manda o clique horas depois. Use a hora **do clique**, e não da chegada: veja [Tempo e Janelas](stream-processing-time-and-windows).

O painel não espera: mostra o que chegou. O recálculo, no dia seguinte, pega a maioria dos atrasados. Depois da fatura, defina uma regra: o que chegar mais tarde entra como ajuste na próxima. Nunca altere uma fatura já enviada.

## Um Anúncio Muito Popular

Dividindo o trabalho por anúncio, o mais famoso sobrecarrega uma máquina. Conte em **dois passos**: cada trabalhador soma uma parte dos cliques, e um segundo junta as somas parciais. Um anúncio com 1 milhão de cliques vira 10 números.

## Quais Cliques Cobrar

Parte dos cliques vem de robôs, de concorrentes e de dedos que escorregaram. Não apague: **marque**, com o motivo. Assim, a regra pode melhorar, e você pode refazer o mês com a regra nova e explicar a diferença ao cliente.

Registre também com **qual versão** da regra cada número foi calculado.

## Filtros

O cliente quer ver por país, aparelho e hora. Cada combinação multiplica as linhas: 1.000 anúncios x 1.440 minutos x 20 países x 3 aparelhos são 86 milhões por dia.

Prepare as duas ou três combinações mais usadas. Para o resto, um [banco em colunas](column-oriented-storage-for-analytics) lê os cliques brutos rapidamente.

## Privacidade

IP e identificadores de usuário são dados pessoais. Guarde pelo tempo necessário para procurar fraudes, e depois apague. As contagens não precisam deles.

## Trade-offs

- **Só brutos**: sempre dá para recalcular, e é mais pesado para consultar.
- **Só contagens**: leve, e um erro fica para sempre.
- **Os dois**: o melhor de cada um, e os números do painel e da fatura podem diferir. Avise o cliente.

## Perguntas de Entrevista

- Por que guardar os cliques brutos se a contagem basta para o painel?
- Por que substituir a contagem, e não somar?
- Um clique chega depois da fatura. O que você faz?
- Por que marcar os cliques falsos, e não apagar?

## Referências

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 6, "Ad Click Event Aggregation"](https://bytebytego.com)
- [Nathan Marz, "How to beat the CAP theorem" (2011) — a divisão batch layer / speed layer que se tornou a Lambda Architecture](http://nathanmarz.com/blog/how-to-beat-the-cap-theorem.html)
- [Apache Flink Documentation — Timely Stream Processing: event time, processing time, and watermarks](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/time/)
- [Uber Engineering — "Real-Time Exactly-Once Ad Event Processing with Apache Flink, Kafka, and Pinot"](https://www.uber.com/blog/real-time-exactly-once-ad-event-processing/)
