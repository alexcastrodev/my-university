---
version: 1.1
updatedAt: 2026-12-24
title: "Algoritmo de Johnson: Caminhos Mínimos Entre Todos os Pares para Grafos Esparsos"
description: "Distâncias entre todos os pares de 2.000 lugares, com alguns custos negativos: 1,8 segundo com Floyd-Warshall, 0,6 com Johnson. Como tirar os custos negativos sem mudar qual caminho é o melhor."
---
## Objetivo

Você quer a distância entre todos os pares. Há poucas estradas por lugar, e alguns custos são negativos. Rodar o [Dijkstra](dijkstra-shortest-paths) a partir de cada lugar seria rápido, mas ele não aceita custos negativos.

O **algoritmo de Johnson** muda os custos para que nenhum seja negativo, sem mudar qual caminho é o melhor. Medido no Java 25:

| Lugares | Estradas por lugar | [Floyd-Warshall](floyd-warshall-all-pairs-shortest-paths) | Johnson |
|---|---|---|---|
| 500 | 5 | 29 ms | 31 ms |
| 1.000 | 5 | 222 ms | 149 ms |
| 2.000 | 5 | 1.837 ms | **584 ms** |
| 1.000 | 500 | **383 ms** | 1.934 ms |

Ele ganha com muitos lugares e poucas estradas. Com muitas estradas, perde feio.

## Casos de Uso

- Distâncias entre todos os pares em um grafo grande com poucas estradas e custos negativos.
- Aprender o truque de ajustar custos, que também aparece em problemas de fluxo.

## Aprofundamento

### A ideia que não funciona

Se o menor custo é -3, por que não somar 3 em todas as estradas? Porque um caminho com 5 estradas ganharia 15, e um com 1 estrada, só 3. O melhor caminho mudaria.

### A ideia que funciona

Dê a cada lugar uma **altura** `h`. O novo custo de uma estrada de `a` até `b` é:

`custo + h(a) - h(b)`

Em um caminho que passa por vários lugares, as alturas do meio se cancelam: cada uma é subtraída na chegada e somada na saída. Só sobram as pontas:

`novo custo do caminho = custo do caminho + h(começo) - h(fim)`

Todos os caminhos entre os mesmos dois lugares mudam o **mesmo** tanto. Então o melhor continua sendo o melhor.

### Exemplo

Dois caminhos de A até C. As alturas são A = 0, B = -4, C = -2:

| Estrada | Custo | Novo custo |
|---|---|---|
| A até C | 8 | 8 + 0 - (-2) = 10 |
| A até B | -4 | -4 + 0 - (-4) = 0 |
| B até C | 2 | 2 + (-4) - (-2) = 0 |

Antes: direto 8, e por B, -2. Depois: 10 e 0. A diferença continua 10, e nada é negativo.

### De onde vêm as alturas

Crie um lugar extra, com uma estrada de custo 0 para todos os outros. Rode o [Bellman-Ford](bellman-ford-shortest-paths) a partir dele. A distância até cada lugar é a sua altura.

Por que isso não deixa nenhum custo negativo? A distância até `b` nunca é maior que a distância até `a` mais a estrada: `h(b) ≤ h(a) + custo`. Passando `h(b)` para o outro lado, `custo + h(a) - h(b)` nunca é menor que 0.

### O código

Ele usa os métodos `bellmanFord` e `dijkstra` das lições anteriores, com o custo de `Edge` como `long`:

```java
static long[][] johnson(int places, List<Road> roads) {
    var withZero = new ArrayList<>(roads);
    for (int i = 0; i < places; i++) withZero.add(new Road(places, i, 0));   // an extra place
    long[] h = bellmanFord(places + 1, withZero, places);

    var graph = new ArrayList<List<Edge>>();
    for (int i = 0; i < places; i++) graph.add(new ArrayList<>());
    for (Road r : roads)                                                     // never negative
        graph.get(r.from()).add(new Edge(r.to(), r.cost() + h[r.from()] - h[r.to()]));

    long[][] all = new long[places][];
    for (int i = 0; i < places; i++) {
        all[i] = dijkstra(graph, i);
        for (int j = 0; j < places; j++)
            if (all[i][j] != Long.MAX_VALUE) all[i][j] += h[j] - h[i];       // undo
    }
    return all;
}
```

Se há um ciclo negativo, o `bellmanFord` lança a exceção, e nada mais roda.

## Trade-offs

- **Nenhum custo negativo? Pule tudo isso**: rode o Dijkstra a partir de cada lugar.
- **Muitas estradas por lugar**: o Floyd-Warshall é mais simples e mais rápido.
- **Fácil de dividir**: depois das alturas, cada Dijkstra é independente, e pode rodar na sua própria thread.
- **Memória**: a resposta ainda tem um número por par. Se você usa uma linha por vez, não precisa guardar tudo.
- **Grafos pequenos**: com 500 lugares, o Bellman-Ford a partir de cada um levou 21 ms, menos que os outros dois. Meça com os seus dados.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 23, Seção 23.3 "Johnson's algorithm for sparse graphs", pp. 662-667 — book
- [Introduction to Algorithms, 4th Edition (MIT Press)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
