---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Sistema de Feed de Notícias"
description: "Com 2 milhões de publicações, o feed calculado na hora levou 0,9 ms. Quando uma consulta simples basta, quando preparar o feed antes, e o problema do famoso com 1 milhão de seguidores."
difficulty: Advanced
readingTime: 5
tags:
  - Fan-out
  - Caching
  - Escalabilidade
  - Modelagem de Dados
prerequisites:
  - Fundamentos de caching
  - Fundamentos de filas de mensagens
related:
  - label: "Scaling Real-Time Messaging: Ordering, Fan-out, and Presence"
    slug: scaling-real-time-messaging-ordering-and-fan-out
  - label: Caching Strategies and CDNs
    slug: caching-strategies-and-cdns
  - label: Object Storage and the Direct-Upload Pattern
    slug: object-storage-and-direct-upload
---

## Visão Geral

A resposta de costume para "projete um feed de notícias" começa com uma cópia para cada seguidor, filas e um banco de grafos. Fiz primeiro a versão mais simples: uma consulta, em uma tabela de 2 milhões de publicações, para alguém que segue 500 pessoas. Levou **0,9 ms**.

Esta lição começa por aí, e mostra quando cada passo mais complicado vale a pena.

Fiz os testes com o PostgreSQL 18, com tudo na memória.

## Passo 1: Calcular na Leitura

```sql
SELECT id FROM post
WHERE author IN (SELECT author FROM follow WHERE follower = 7)
ORDER BY id DESC
LIMIT 20;
```

O banco percorre as publicações mais recentes e para em 20. Cada publicação é gravada **uma vez**.

Fica pior quando as pessoas seguidas publicam pouco: o banco precisa passar por muitas publicações dos outros até achar 20. Aí, busque as últimas de cada autor, com um índice em `(author, id)`. No meu teste, isso levou 2,9 ms.

Para a maioria dos produtos, pare aqui, com um cache de alguns segundos.

## Passo 2: Preparar na Publicação

Cada pessoa tem uma lista pronta. Quando alguém publica, o identificador entra na lista de cada seguidor.

```mermaid
flowchart LR
    P["Ana publica"] --> Q["Fila"]
    Q --> W["Trabalhadores"]
    W --> F1[("Feed da Bia")]
    W --> F2[("Feed do Carlos")]
    R["Bia abre"] --> F1
```

| | Na leitura | Na publicação |
|---|---|---|
| Abrir o feed | 0,9 a 2,9 ms | **0,3 ms** |
| Publicar, com 1 milhão de seguidores | 1 linha | 1 milhão de linhas, **1,3 s** |
| Espaço | uma cópia | uma por seguidor |
| Deixar de seguir, apagar, bloquear | imediato | é preciso limpar as listas, ou filtrar na leitura |

## Passo 3: Os Dois

Uma pessoa famosa publica e gera 1 milhão de escritas. Se dez fazem isso juntas, a fila atrasa e o feed de **todo mundo** fica para trás.

- **Pessoas comuns**: prepare na publicação.
- **Famosos**: não distribua. Ao abrir o feed, busque as últimas publicações dos famosos que a pessoa segue e junte com a lista pronta.
- **Quem não abre o aplicativo há semanas**: não prepare. Calcule se voltar.

A lista guarda só identificadores, e só as centenas mais recentes. O texto e a contagem de curtidas vêm na hora, do cache.

## Virar a Página

Com `OFFSET`, carreguei a primeira página, chegaram 6 publicações novas e pedi a segunda:

| | Repetidas na página 2 | Tempo na posição 40.000 |
|---|---|---|
| `OFFSET 20` | **6 de 20** | 2,2 ms |
| Cursor: `WHERE id < último` | **0** | 0,1 ms |

Use sempre um cursor em listas que mudam.

## A Ordem

Por data é simples e previsível. Por relevância prende as pessoas por mais tempo, e exige um segundo passo: juntar algumas centenas de candidatas, dar uma nota a cada uma e ordenar.

Seja qual for, filtre na **leitura**: pessoas bloqueadas, publicações apagadas e as que viraram privadas. Não confie em uma lista preparada horas atrás.

## Trade-offs

- **Na leitura**: pouco espaço e sempre certo, e mais pesado com muitas pessoas seguidas.
- **Na publicação**: leitura rápida, e muita escrita que talvez ninguém leia.
- **Misto**: resolve os famosos, e há dois caminhos para manter.

## Perguntas de Entrevista

- Quando uma consulta simples basta?
- Por que um famoso atrasa o feed dos outros?
- Por que o `OFFSET` repete publicações?
- Alguém bloqueou uma pessoa. Que feed já preparado exige cuidado?

## Referências

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Capítulo 11, "Design A News Feed System"](https://bytebytego.com)
- Raffi Krikorian (Twitter), ["Timelines at Scale" — QCon San Francisco 2012](https://www.infoq.com/presentations/Twitter-Timeline-Scalability/)
- Meta Engineering, ["Serving Facebook Multifeed: Efficiency, performance gains through redesign"](https://engineering.fb.com/2015/03/10/production-engineering/serving-facebook-multifeed-efficiency-performance-gains-through-redesign/)
- Documentação do Redis, ["Redis sorted sets"](https://redis.io/docs/latest/develop/data-types/sorted-sets/)
