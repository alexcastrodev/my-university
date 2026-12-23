---
version: 1.0
updatedAt: 2026-12-23
title: "HyperLogLog e Count-Min Sketch"
description: "Contar um milhão de itens diferentes em 16 KB em vez de 80 MB, e achar os mais frequentes sem um contador para cada. Como as duas estruturas funcionam, o erro medido em cada uma, e quando uma contagem exata é melhor."
difficulty: Advanced
readingTime: 8
tags:
  - Estruturas de Dados
  - Análise de Dados
  - Streaming
  - Probabilístico
prerequisites: []
related:
  - label: "Redis vs. Memcached: Choosing an In-Memory Cache"
    slug: redis-vs-memcached
  - label: "Stream Processing: Time and Windows"
    slug: stream-processing-time-and-windows
  - label: "Designing Ad Click Event Aggregation"
    slug: ad-click-event-aggregation
  - label: "Rate Limiting"
    slug: rate-limiting
---

## Visão Geral

Quantos visitantes diferentes o site teve hoje? Quais são os 10 produtos mais pedidos da última hora? Uma resposta exata exige guardar cada item. **Sketches** (resumos probabilísticos) respondem com um erro pequeno e conhecido, usando uma quantidade fixa de memória que não cresce com o tráfego. Os dois mais usados são o **HyperLogLog**, para contar itens diferentes, e o **Count-Min Sketch**, para contar quantas vezes cada item apareceu.

São da mesma família do Bloom filter, que responde "já vi este?".

## HyperLogLog: Quantos Diferentes

### A ideia

Jogue uma moeda até sair cara. Se alguém diz que a sua maior sequência de coroas foi 10, provavelmente jogou umas mil vezes. O HyperLogLog faz isso com o hash de cada item: conta os zeros do começo, e guarda só a **maior** contagem vista.

Um só valor variaria muito. Então os primeiros bits do hash escolhem um de 16.384 registradores, e o resultado final é uma média (harmônica) de todos. Um item repetido tem o mesmo hash e não muda nada, que é exatamente o que queremos.

### Medido

Uma implementação de umas 10 linhas em Python, com 16.384 registradores de 1 byte:

| Itens diferentes | Estimativa | Erro |
|---|---|---|
| 1.000 | 997 | 0,3% |
| 100.000 | 99.534 | 0,5% |
| 1.000.000 | 981.115 | 1,9% |

Ela sempre usa 16 KB. Um `set` com o mesmo milhão de textos usou 80 MB.

O paper de Flajolet e colegas dá o erro típico: `1,04 / √registradores`, aqui 0,81%. É um desvio padrão, não um limite: em 20 repetições com outros hashes, a pior teve erro de 1,2%, e o 1,9% acima foi um caso azarado.

### A propriedade que importa: união

Dois HyperLogLogs se juntam pegando o maior valor de cada registrador. O resultado é **idêntico** ao de uma só estrutura que tivesse visto tudo.

Um servidor viu os itens 0 a 599.999, e outro, 400.000 a 999.999:

| Operação | Resultado | Correto |
|---|---|---|
| somar as duas contagens | 1.181.969 | não: conta duas vezes os que são comuns |
| juntar as estruturas | 981.115 | a mesma estimativa de um servidor que viu tudo |

Isso permite guardar um por hora e responder por dia, semana ou mês, ou um por servidor e juntar no fim. Com números exatos por hora, isso é impossível.

No Redis: `PFADD visits:2026-12-23 user:42`, `PFCOUNT`, `PFMERGE`. Usa 12 KB por chave.

## Count-Min Sketch: Quantas Vezes Cada Um

### A ideia

Uma tabela com 5 linhas e `w` colunas de contadores. Cada item soma 1 em uma coluna de cada linha, escolhida por 5 hashes diferentes. Para ler, pegue o **menor** dos 5 valores: as colisões só somam, então o menor é o menos contaminado.

```python
def add(item):
    for row in range(depth):
        table[row][hash(row, item) % width] += 1

def estimate(item):
    return min(table[row][hash(row, item) % width] for row in range(depth))
```

### Medido

Um milhão de eventos sobre 200 mil itens possíveis, com alguns muito populares:

| Item | Real | 40 KB | 400 KB |
|---|---|---|---|
| o mais frequente | 77.822 | 77.976 | 77.827 |
| o 10º | 7.916 | 8.101 | 7.918 |
| o 100º | 770 | 881 | 771 |
| um raro | 12 | **82** | 14 |

Nenhuma estimativa ficou abaixo do valor real, para nenhum item: **ele nunca subestima**. O erro é em média o mesmo para todos (166 com 40 KB), então é irrelevante para os populares e péssimo para os raros. Serve para achar quem está no topo, não para saber a contagem de qualquer um.

A garantia do paper: o erro é no máximo `e × eventos / largura`, com probabilidade de pelo menos `1 - e^-profundidade`. Com 2.000 colunas, 1.359. Com 20.000, 136.

### Usos

- Quem são os clientes que mais enviam requisições, para limitá-los.
- Quais chaves do cache estão quentes demais.
- Os itens mais frequentes: um sketch mais uma lista pequena com o topo atual.

## Qual Usar

| Pergunta | Estrutura | Erro típico |
|---|---|---|
| já vi este item? | Bloom filter | diz sim sem ter visto |
| quantos diferentes? | HyperLogLog | cerca de 1%, para mais ou para menos |
| quantas vezes este? | Count-Min Sketch | sempre para mais |
| qual é o p99? | t-digest ou DDSketch | pequeno nos extremos |

## Antes de Usar Um

Com 100 mil itens, use `COUNT(DISTINCT ...)` ou um `HashSet`. Um sketch vale a pena quando o conjunto exato não cabe na memória, quando há **muitos** contadores (um por página, por cliente, por hora), ou quando é preciso juntar resultados parciais.

Não use um sketch para cobrança, para estoque, ou para um limite que alguém vai contestar. Nesses casos o erro tem dono.

## Trade-offs

- **Eles não listam os itens.** Você descobre quantos são, mas não quais.
- **Eles não removem.** Não há como tirar um item de um HyperLogLog. Use um por período e descarte os antigos.
- **A interseção é imprecisa.** Calculá-la por subtração junta os erros de três estimativas, e pode errar muito mais que 1%.
- **Um atacante pode escolher os itens.** Com um hash conhecido, dá para inflar uma contagem. Use um hash com chave secreta se a entrada vem de fora.

## Perguntas de Entrevista

- Você guarda o número de visitantes diferentes por hora. Por que não dá para somar 24 valores e obter o do dia? Como resolver?
- Por que o Count-Min Sketch usa o mínimo e não a média?
- Como você acharia as 100 músicas mais tocadas da última hora sem um contador por música?
- Em que caso você se recusaria a usar um sketch, mesmo com muitos dados?

## Referências

- [Flajolet, Fusy, Gandouet e Meunier, "HyperLogLog: the analysis of a near-optimal cardinality estimation algorithm", AofA 2007](https://algo.inria.fr/flajolet/Publications/FlFuGaMe07.pdf)
- [Cormode e Muthukrishnan, "An improved data stream summary: the count-min sketch and its applications", Journal of Algorithms](https://doi.org/10.1016/j.jalgor.2003.12.001)
- [Redis: Probabilistic data types](https://redis.io/docs/latest/develop/data-types/probabilistic/)
