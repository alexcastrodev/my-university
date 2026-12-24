---
version: 1.1
updatedAt: 2026-12-24
title: "Estimativa de Capacidade em Guardanapo (Back-of-the-Envelope)"
description: "Com 50% de uso, um pedido leva o dobro do seu tempo. Com 95%, 20 vezes. Quatro contas curtas que decidem um projeto, o que uma máquina aguenta, e por que nunca planejar para 100%."
difficulty: Intermediate
readingTime: 5
tags:
  - System Design
  - Performance
  - Escalabilidade
  - Sistemas Distribuídos
  - Estimativa
prerequisites:
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
  - label: "Horizontal vs. Vertical Scaling"
    slug: horizontal-vs-vertical-scaling
related:
  - label: "Designing a URL Shortener"
    slug: url-shortener
  - label: "Scalability and Maintainability: Load Parameters and the Operability-Simplicity-Evolvability Triad"
    slug: scalability-and-maintainability-principles
  - label: "Object Storage and the Direct-Upload Pattern"
    slug: object-storage-and-direct-upload
  - label: "Designing a Distributed Key-Value Store"
    slug: key-value-store-design
---

## Visão Geral

"Vamos ter 1 milhão de pedidos por dia!" Parece muito. São **12 por segundo**, e um servidor pequeno aguenta.

Dois minutos de conta evitam meses da arquitetura errada. O objetivo não é acertar. É saber se a resposta é 10, 10 mil ou 10 milhões. Esta lição tem quatro contas e uma armadilha.

## Conta 1: Por Segundo

Um dia tem 86.400 segundos. Arredonde para 100 mil:

| Por dia | Por segundo, em média |
|---|---|
| 1 milhão | 12 |
| 100 milhões | 1.200 |
| 1 bilhão | 12.000 |

Ninguém usa o sistema de forma igual. Multiplique por **3** para o pico de um dia comum, e pense à parte em promoções e eventos.

## Conta 2: Armazenamento

`quantidade por dia x tamanho x dias x cópias`

100 milhões de linhas de 100 bytes por dia são 10 GB por dia, 3,65 TB por ano. Com 3 cópias, 11 TB. Some os índices, que podem dobrar isso.

Útil de lembrar: 1 milhão x 1 KB = 1 GB. 1 bilhão x 1 KB = 1 TB.

## Conta 3: Rede

`pedidos por segundo x tamanho da resposta`

1.000 por segundo x 200 KB = 200 MB por segundo, ou **1,6 gigabit**. Já não cabe em uma placa de rede de 1 gigabit. Imagens e vídeos quase sempre levam a uma [CDN](caching-strategies-and-cdns); JSON quase nunca.

Atenção à unidade: redes são vendidas em **bits**, e arquivos se medem em **bytes**. É um fator de 8.

## Conta 4: Quantos ao Mesmo Tempo

É a **lei de Little**: `ao mesmo tempo = por segundo x duração`.

200 pedidos por segundo, cada um usando o banco por 50 ms: `200 x 0,05 = 10` conexões ocupadas. Se a consulta ficar lenta, com 500 ms, viram 100, e o pool acaba. O tráfego não mudou.

## A Armadilha: 100% de Uso

Se um servidor aguenta 1.000 por segundo, ele funciona com 950? Simulei uma fila com 2 milhões de pedidos que chegam ao acaso:

| Uso | Tempo médio | Os 1% mais lentos |
|---|---|---|
| 50% | 2 vezes o serviço | 9 vezes |
| 80% | 5 vezes | 23 vezes |
| 90% | 10 vezes | 46 vezes |
| 95% | **20 vezes** | **95 vezes** |

Um pedido que leva 10 ms sozinho leva 200 ms em média com 95% de uso. Os pedidos não chegam de forma igual, e não há folga para a fila esvaziar.

A média segue `1 / (1 - uso)`. Planeje para **60 a 70%** no pico, e lembre que, se um de três servidores cair, os outros dois recebem 50% a mais.

O modelo tem um servidor e chegadas ao acaso. Com vários servidores dividindo uma fila, a curva sobe mais tarde, e sobe do mesmo jeito.

## O Que uma Máquina Aguenta

Medido nas outras lições desta trilha, tudo em contêineres em um notebook:

| | Por segundo |
|---|---|
| PostgreSQL, alterando a mesma linha | 5 mil |
| PostgreSQL, inserindo linhas | 23 mil |
| Redis | 198 mil |
| Memcached | 542 mil |
| Kafka, em lotes grandes | 1 milhão |

Não copie esses números para o seu projeto: eles mostram a **ordem de grandeza**. Meça com os seus dados.

E as latências de costume: memória, 100 nanossegundos. SSD, cerca de 100 microssegundos. Outra máquina no mesmo datacenter, 0,5 ms. Outro continente, 150 ms. Entre a primeira e a última há um fator de 1,5 milhão.

## Um Exemplo Completo

Um aplicativo de fotos, 10 milhões de pessoas por dia, cada uma vê 50 fotos e 1 em cada 10 envia uma:

```mermaid
flowchart LR
    U["10 milhões de pessoas"] --> V["500 milhões de visualizações por dia: 6 mil/s, pico 18 mil/s"]
    U --> E["1 milhão de envios por dia: 12/s"]
    V --> N["x 200 KB = 3,6 GB/s: CDN"]
    E --> D["x 2 MB = 2 TB por dia: armazenamento de objetos"]
```

A conclusão veio sozinha: os envios são triviais, as visualizações precisam de uma CDN, e as fotos não vão para o banco. O resto do projeto discute detalhes.

## Trade-offs

- **Arredondar muito** permite calcular de cabeça, e não serve para comprar máquinas.
- **Suposições erradas** pesam mais que contas erradas. Diga em voz alta, para alguém corrigir.
- **Planejar 100 vezes maior** custa dinheiro e complexidade hoje. Planeje para 10 vezes, e saiba qual será o próximo limite.

## Perguntas de Entrevista

- Quantos pedidos por segundo são 100 milhões por dia?
- Por que um servidor com 95% de uso responde 20 vezes mais devagar?
- A consulta foi de 50 para 500 ms. O que acontece com as conexões?
- No exemplo das fotos, que número decide a arquitetura?

## Referências

- [Alex Xu e Sahn Lam, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Capítulo 2, "Back-of-the-Envelope Estimation"](https://bytebytego.com)
- [Colin Scott — "Latency Numbers Every Programmer Should Know" (visualização interativa, baseada nos números de Peter Norvig e Jeff Dean)](https://colin-scott.github.io/personal_website/research/interactive_latency.html)
- [Jonas Bonér et al. — "Latency Numbers Every Programmer Should Know" (GitHub Gist)](https://gist.github.com/jboner/2841832)
- [Google SRE Book — Capítulo 4: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)
