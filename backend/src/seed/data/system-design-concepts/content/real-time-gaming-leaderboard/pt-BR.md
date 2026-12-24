---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Leaderboard de Jogo em Tempo Real"
description: "Com 5 milhões de jogadores, descobrir a posição de alguém do meio levou 36,7 ms no PostgreSQL e 0,1 ms no Redis. O top 10 é fácil nos dois. Empates, semanas, milhões de jogadores e trapaças."
difficulty: Intermediate
readingTime: 5
tags: [Caching, Estruturas de Dados, Sistemas em Tempo Real, Escalabilidade]
prerequisites: ["Caching Strategies and CDNs", "Fundamentos de sorted set / skip list"]
related:
  - {label: "Caching Strategies and CDNs", slug: caching-strategies-and-cdns}
  - {label: "Consistent Hashing", slug: consistent-hashing}
  - {label: "Read/Write Splitting and CQRS-Lite", slug: read-write-splitting-and-cqrs-lite}
---

## Visão Geral

Um placar responde a duas perguntas: "quem são os 10 melhores?" e "qual é a minha posição?". Parecem iguais. Com 5 milhões de jogadores:

| | PostgreSQL 18, com índice | Redis 8 |
|---|---|---|
| Os 10 melhores | 0,3 ms | 0,2 ms |
| Posição de alguém do topo | 0,2 ms | |
| Posição de alguém do meio | **36,7 ms** | **0,1 ms** |

A segunda pergunta é a difícil. Esta lição explica por quê, e mostra o que fazer antes e depois do Redis.

## Por Que a Posição É Cara

O índice está ordenado, então os 10 melhores estão em uma ponta. Já a posição é uma **contagem**: quantos têm mais pontos? Para alguém do meio, são 2,5 milhões de linhas.

```sql
SELECT count(*) FROM score WHERE points > 500000;
```

Para um jogo com 50 mil jogadores, isso custa muito pouco. Fique no banco que você já tem.

## Com o Redis

Um *sorted set* mantém os membros em ordem e também sabe quantos há em cada trecho, então a posição não precisa contar um por um:

```text
ZINCRBY week:52 10 ana
ZREVRANGE week:52 0 9 WITHSCORES
ZREVRANK week:52 ana
```

Os três comandos: somar 10 pontos, os 10 melhores, e a minha posição (começando do zero). Os 5 milhões de jogadores ocuparam 134 MB no Redis 8.12.

```mermaid
flowchart LR
    J["Servidor do jogo: partida acabou"] --> D[("PostgreSQL: partidas")]
    D --> W["Trabalhador"]
    W -->|"ZINCRBY"| R[("Redis: posições")]
    A["Aplicativo"] -->|"top 10, minha posição"| R
```

O banco guarda as partidas, e o Redis só as posições. Se o Redis se perder, refaça a partir das partidas.

`ZINCRBY` repetido soma duas vezes. Se o trabalhador pode processar a mesma partida de novo, grave o **total** com `ZADD`, calculado no banco.

## Empates

Três jogadores com 100 pontos saíram nesta ordem: `zeca`, `bia`, `ana`. Com pontos iguais, o Redis usa o **nome**, de trás para a frente. Ninguém aceita perder por causa do alfabeto.

A regra de costume é: quem chegou primeiro ganha. Ponha o tempo dentro da nota:

`nota = pontos x 10.000.000 + segundos que faltam para o fim da semana`

O Redis guarda a nota como um número decimal de 64 bits, exato até cerca de 9 quatrilhões. Com essa fórmula há espaço para 900 milhões de pontos.

## Semanas e Países

Uma chave para cada placar: `week:52`, `week:52:br`. Ao mudar a semana, uma chave nova começa vazia, sem apagar nada à meia-noite. Ponha uma validade nas antigas.

"Entre os meus amigos" não precisa de nada disso: busque os pontos de 200 amigos e ordene na aplicação.

## Centenas de Milhões

Um Redis aguenta dezenas de milhões. Se precisar de mais, divida por **faixa de pontos**: 0 a 999 em um, 1.000 a 1.999 em outro. A posição é a da minha faixa mais a quantidade das faixas acima.

Ou pergunte o que o jogador quer saber. O número 48.312.907 não diz nada. "**Você está entre os 12% melhores**" diz, e só precisa de uma tabela com quantos jogadores há em cada faixa de pontos, atualizada a cada minuto.

## Trapaças

Os pontos vêm do **servidor do jogo**, e nunca do aplicativo. Qualquer pedido enviado pelo celular pode ser forjado. Confira também o impossível: 500 vitórias em uma hora.

## Trade-offs

- **PostgreSQL**: nada novo para manter, e a posição fica cara com milhões.
- **Redis**: posição imediata, e um segundo lugar que precisa bater com o primeiro.
- **Posição aproximada**: muito barata, e não serve para dar prêmios.

## Perguntas de Entrevista

- Por que o top 10 é barato e a minha posição é cara?
- Como o Redis desempata, e como mudar isso?
- Por que usar uma chave por semana?
- Quando "entre os 12% melhores" é melhor que o número exato?

## Referências

- [Alex Xu e Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Capítulo 10, "Real-Time Gaming Leaderboard"](https://bytebytego.com)
- [Redis Documentation — Sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/)
- [Redis Documentation — Scaling with Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/)
- [AWS Database Blog — Building a real-time gaming leaderboard with Amazon ElastiCache for Redis](https://aws.amazon.com/blogs/database/building-a-real-time-gaming-leaderboard-with-amazon-elasticache-for-redis/)
