---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Serviço de Proximidade"
description: "Entre 3 milhões de lojas, achar as que estão a até 2 km levou 104 ms sem índice e 0,9 ms com um espacial. Dois índices comuns levaram 2,4 ms. Como buscar por distância, e por que não esquecer a célula vizinha."
difficulty: Intermediate
readingTime: 5
tags: [Geoespacial, Sharding, Caching, Escalabilidade]
prerequisites: ["Fundamentos de Geohashing / Quadtree", "Consistent Hashing"]
related:
  - {label: "Consistent Hashing", slug: consistent-hashing}
  - {label: "Caching Strategies and CDNs", slug: caching-strategies-and-cdns}
  - {label: "Designing Nearby Friends", slug: nearby-friends}
  - {label: "Designing Google Maps", slug: designing-google-maps}
---

## Visão Geral

"Quais lojas estão a até 2 km de mim?" Pus 3 milhões de lojas em 300 cidades e pedi as que estão perto de um ponto em São Paulo. São 68.

| Como | Tempo |
|---|---|
| Sem índice | 104 ms |
| Dois índices comuns, latitude e longitude | 2,4 ms |
| Índice espacial no PostgreSQL | **0,9 ms** |
| Redis, `GEOSEARCH` | **0,2 ms** |

O conselho de costume diz que dois índices comuns não funcionam. Aqui funcionaram razoavelmente. O conselho é sobre o trabalho desperdiçado, e esta lição mostra onde ele aparece.

Fiz os testes com o PostgreSQL 18 e o Redis 8.

## O Que o Índice Comum Faz

Um índice em latitude acha uma **faixa** que dá a volta no mundo inteiro. O de longitude acha outra. O banco cruza as duas:

| | Linhas lidas no índice |
|---|---|
| Faixa de latitude | 5.951 |
| Faixa de longitude | 3.954 |
| Nas duas, e a até 2 km | **68** |

Quanto mais lojas na mesma latitude em outras cidades, mais se desperdiça. O índice espacial agrupa por proximidade nas duas direções, e vai direto à região.

## No PostgreSQL

```sql
CREATE EXTENSION cube;
CREATE EXTENSION earthdistance;

CREATE INDEX shop_place ON shop USING gist (ll_to_earth(lat, lon));

SELECT id FROM shop
WHERE earth_box(ll_to_earth(-23.55, -46.63), 2000) @> ll_to_earth(lat, lon)
  AND earth_distance(ll_to_earth(lat, lon), ll_to_earth(-23.55, -46.63)) <= 2000;
```

As duas condições são necessárias. A primeira usa o índice e acha uma **caixa**. A segunda tira os cantos da caixa, que ficam fora do círculo.

As 20 mais próximas, sem distância máxima, levaram 0,3 ms com o mesmo índice (`ORDER BY ... <-> ... LIMIT 20`).

O `earthdistance` já vem com o PostgreSQL e trata a Terra como uma esfera, o que basta aqui. Para bairros, áreas de entrega e rotas, use o **PostGIS**.

## Não Calcule com Graus

Um grau de latitude tem cerca de 111 km em qualquer lugar. Um de longitude depende de onde você está:

| | 1 grau de longitude |
|---|---|
| Equador | 111 km |
| São Paulo | 102 km |
| Oslo | 56 km |

Quem usa "0,02 grau" como 2 km nas duas direções acha metade da largura em Oslo.

## Células: Geohash

O geohash divide o mundo em retângulos e dá um texto a cada um. Começos iguais são lugares próximos, então um índice comum basta: `WHERE cell LIKE '6gyf4b%'`.

```mermaid
flowchart TB
    P["Minha posição"] --> C["Minha célula"]
    C --> V["+ as 8 vizinhas"]
    V --> D["Calcular a distância real"]
    D --> R["Tirar as que estão fora do raio"]
```

A armadilha é a borda. Dois pontos a **14 metros** um do outro, em Greenwich:

- `gcpuzg`
- `u10hb5`

Nada em comum. Em uma simulação com células de 1,2 por 0,6 km, só **21%** dos lugares a até 1 km estavam na mesma célula que a pessoa. Busque sempre as 8 vizinhas também, com células pelo menos do tamanho do raio.

Células servem muito bem para cache, para dividir dados entre máquinas e para contar ("quantos carros nesta área").

## O Serviço Completo

Lojas mudam pouco e são muito lidas. Então:

- **Uma tabela e um índice espacial** resolvem a maioria dos casos, com cópias para leitura.
- **Cache por célula**, e não por posição exata, que quase nunca se repete.
- **Devolva pouco**: identificador, nome e distância, 20 por vez.
- **Filtre na mesma consulta** ("aberto agora", "pizza"). Filtrar depois pode deixar a página vazia.
- **A posição da pessoa é um dado pessoal.** Não grave nos logs.

Para o que se move o tempo todo, veja [Amigos Próximos](nearby-friends).

## Trade-offs

- **PostgreSQL**: filtros e distância juntos, e já está no seu projeto.
- **Redis**: mais rápido, só por posição, e mais uma cópia para manter.
- **Células**: simples e boas para cache, e exigem cuidado nas bordas.

## Perguntas de Entrevista

- O que se desperdiça com um índice em latitude?
- Por que há duas condições na consulta do PostgreSQL?
- Por que dois lugares a 14 metros podem ter células tão diferentes?
- Por que um grau de longitude não tem um tamanho fixo?

## Referências

- [Alex Xu e Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Capítulo 1, "Proximity Service"](https://bytebytego.com)
- [Google, "S2 Geometry Library" — hierarquia de células, curva de Hilbert, e region coverer](https://s2geometry.io/)
- [Movable Type Scripts, "Geohash" — intercalamento de bits, tabela de precisão, e cálculo de vizinhos](https://www.movable-type.co.uk/scripts/geohash.html)
