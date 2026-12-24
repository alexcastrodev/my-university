---
version: 1.1
updatedAt: 2026-12-24
title: "Design do Google Maps"
description: "Para achar uma rota entre 1 milhão de cruzamentos, o Dijkstra visitou 902 mil. Com 8 marcos calculados antes, 1.279, e a mesma rota. Mapa em pedaços, rotas e hora de chegada."
difficulty: Advanced
readingTime: 5
tags: [Geoespacial, Algoritmos de Roteamento, Escalabilidade, Caching]
prerequisites: ["Fundamentos de algoritmos de grafos", "Designing a Proximity Service"]
related:
  - {label: "Designing a Proximity Service", slug: proximity-service}
  - {label: "Caching Strategies and CDNs", slug: caching-strategies-and-cdns}
  - {label: "Polyglot Persistence", slug: polyglot-persistence}
---

## Visão Geral

Fiz um mapa com 1 milhão de cruzamentos, com ruas comuns e avenidas 4 vezes mais rápidas, e pedi uma rota que o atravessa. Todos os jeitos abaixo acharam a **mesma** melhor rota:

| Algoritmo | Cruzamentos visitados | Tempo |
|---|---|---|
| Dijkstra | 902.370 | 850 ms |
| A*, com a distância reta | 444.780 | 541 ms |
| A*, com 8 marcos | **1.279** | **29 ms** |

O último levou 5,3 segundos para preparar, uma vez. Um aplicativo de mapas é uma sequência de decisões desse tipo: calcular antes o que não muda.

São três sistemas: **desenhar** o mapa, **achar** a rota e **estimar** o tempo. Os testes são em Node.js 24.

## Desenhar: O Mundo em Pedaços

O mapa é dividido em quadrados (*tiles*). A cada nível de zoom, cada quadrado vira quatro:

| Zoom | Quadrados |
|---|---|
| 0 | 1, o mundo inteiro |
| 14 | 268 milhões, um bairro |
| 21 | 4,4 trilhões, um prédio |

O endereço é calculado pelo celular: `/{zoom}/{x}/{y}`. Como o quadrado é igual para todos e muda pouco, fica em uma [CDN](caching-strategies-and-cdns), e o seu servidor quase não vê os pedidos.

Hoje se usam **quadrados vetoriais**: vão as linhas e os nomes, e o celular desenha. São menores, giram, mudam de idioma e têm modo escuro, sem outra imagem. Os quadrados do oceano nem são gerados.

## Achar: A Rota

Cruzamentos são pontos, ruas são linhas, e o peso é o **tempo** para percorrer. O Dijkstra abre em todas as direções, como água se espalhando. O A* prefere as que parecem levar ao destino.

A questão é como estimar o que falta. A distância reta é otimista demais. Os marcos são melhores:

1. Escolha 8 pontos nas bordas do mapa.
2. Calcule o tempo de cada um até todos os cruzamentos. Guarde.
3. Se o marco M está a 50 minutos do destino e a 20 daqui, faltam pelo menos 30.

```mermaid
flowchart LR
    M["Marco"] -->|"20 min"| A["Aqui"]
    M -->|"50 min"| D["Destino"]
    A -.->|"pelo menos 30 min"| D
```

Nunca estimar mais que o valor real é o que garante a melhor rota.

Com **trânsito**, os tempos só aumentam em relação à rua livre. Então os marcos calculados com as ruas livres continuam valendo. Fechar uma rua também. Meu teste usou ruas com tempos iguais nos dois sentidos; com mão única, são necessárias duas tabelas por marco.

Motores reais, como OSRM e Valhalla, usam ideias mais fortes: atalhos já calculados entre as estradas importantes. Ninguém vai de São Paulo ao Rio olhando cada ruazinha no meio.

## Estimar: A Hora de Chegada

- **A base** é o tempo de costume de cada trecho, por dia da semana e hora.
- **O presente** vem de celulares que estão passando ali. A posição é ligada à rua mais provável, já que o GPS erra por vários metros.
- **Para uma viagem longa**, use o trânsito previsto para a hora em que você vai **passar** ali, e não o de agora.

O celular junta as posições e manda a cada 15 segundos ou mais, para poupar bateria. Para o trânsito, tire a identificação: a média de uma rua não precisa saber quem passou.

## Durante a Viagem

O celular guarda a rota e os quadrados em volta dela, e continua sem sinal. É também o celular que percebe uma curva errada. O servidor só entra para recalcular e avisar de um acidente novo.

## Não Escreva Isto

Use os dados do OpenStreetMap, com o MapLibre na tela e o OSRM ou o Valhalla para rotas, ou uma API paga. Antes de escolher, compare o preço por mil pedidos com o seu tráfego: é onde a conta surpreende.

## Trade-offs

- **Calcular antes**: rotas rápidas, e mudanças no mapa exigem preparar de novo.
- **Marcos**: fáceis de adaptar ao trânsito, e mais lentos que atalhos prontos.
- **Quadrados vetoriais**: pequenos e flexíveis, e mais trabalho para o celular.

## Perguntas de Entrevista

- Por que o Dijkstra visita quase o mapa inteiro?
- Por que a estimativa nunca pode ser maior que o valor real?
- Por que os marcos continuam valendo com trânsito?
- Por que os quadrados ficam em uma CDN?

## Referências

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Capítulo 3, "Google Maps"](https://bytebytego.com)
- [Geisberger, Sanders, Schultes, Delling, "Contraction Hierarchies: Faster and Simpler Hierarchical Routing in Road Networks" (WEA 2008)](https://link.springer.com/chapter/10.1007/978-3-540-68552-4_24)
- [OpenStreetMap Wiki, "Slippy map tilenames" — the z/x/y tile addressing scheme and zoom-level math](https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames)
- [DeepMind, "Traffic prediction with advanced Graph Neural Networks" — how ETA models learn over the road network](https://deepmind.google/discover/blog/traffic-prediction-with-advanced-graph-neural-networks/)
