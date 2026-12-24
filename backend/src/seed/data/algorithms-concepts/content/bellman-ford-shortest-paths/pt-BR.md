---
version: 1.1
updatedAt: 2026-12-24
title: "Bellman-Ford: Caminhos Mínimos com Arestas Negativas e Detecção de Ciclos"
description: "Trocar dólar por euro, iene e de volta deu um lucro de 0,5%. Em um grafo, isso é um ciclo negativo, e o Bellman-Ford o encontra. Como ele funciona, e por que levou 12 rodadas e não 10 mil."
---
## Objetivo

Com estas cotações inventadas, troque 1 dólar por euros, os euros por ienes, e os ienes por dólares:

`1 × 0,92 × 170,5 × 0,00641 = 1,0055`

Você termina com mais do que tinha. Repetindo, o lucro não para. Em um grafo, isso é um **ciclo negativo**: um círculo em que cada volta diminui o custo. Com um desses, "o caminho mais curto" não existe.

O [Dijkstra](dijkstra-shortest-paths) não lida com isso. O **Bellman-Ford** aceita custos negativos, e **avisa** se há um ciclo negativo.

## Casos de Uso

- Custos que podem ser ganhos: reembolsos, energia recuperada em uma descida, descontos.
- Achar um círculo de trocas que dá lucro.
- Redes em que cada máquina só conhece os vizinhos, como no protocolo RIP.

## Aprofundamento

### Olhe tudo, muitas vezes

A ideia é quase simples demais. Para cada estrada, veja se ela melhora a distância do destino. Quando terminar todas, comece de novo. Pare quando nada mudar.

```java
record Road(int from, int to, int cost) {}

static long[] bellmanFord(int places, List<Road> roads, int start) {
    long[] best = new long[places];
    Arrays.fill(best, Long.MAX_VALUE);       // not reached
    best[start] = 0;
    for (int round = 1; round <= places; round++) {
        boolean changed = false;
        for (Road r : roads)
            if (best[r.from()] != Long.MAX_VALUE && best[r.from()] + r.cost() < best[r.to()]) {
                best[r.to()] = best[r.from()] + r.cost();
                changed = true;
            }
        if (!changed) return best;           // nothing improved: it is ready
    }
    throw new IllegalArgumentException("there is a negative cycle");
}
```

### Por que termina

Um caminho mais curto não repete lugares, então tem no máximo `places - 1` estradas. A rodada 1 acerta os caminhos com 1 estrada. A rodada 2, os de 2 estradas. Depois de `places - 1` rodadas, todos estão certos.

Se a rodada de número `places` **ainda** melhora algo, existe um caminho que fica melhor repetindo lugares. Só pode ser um ciclo negativo.

### Quantas rodadas na prática

Com 10 mil lugares:

| Grafo | Rodadas | Tempo |
|---|---|---|
| Aleatório, 5 estradas por lugar | **12** | 1,3 ms |
| Uma linha, com as estradas na melhor ordem | 2 | não medido |
| A mesma linha, na ordem contrária | **10.000** | 90 ms |

No grafo aleatório, foi até mais rápido que o Dijkstra (2,6 ms). A variável `changed` é o que permite parar cedo. Sem ela, seriam sempre 10 mil rodadas.

Mas o pior caso é real: o número de lugares vezes o número de estradas. Com grafos grandes e dados que você não controla, isso é um risco.

### Dinheiro como um grafo

Cotações se multiplicam, e caminhos se somam. O logaritmo transforma um no outro. Se o custo de cada troca é `-log(cotação)`, multiplicar cotações é o mesmo que somar custos. Um produto maior que 1 vira uma soma menor que 0.

Dei as três moedas acima ao código, com custos em números inteiros. A resposta foi `there is a negative cycle`.

Na vida real, cada troca tem uma taxa, e a oportunidade dura um instante.

### Qual usar

| Situação | Algoritmo |
|---|---|
| Todos os passos custam o mesmo | [BFS](breadth-first-search) |
| Nenhum custo negativo | [Dijkstra](dijkstra-shortest-paths) |
| Sem ciclos | [Uma passada](dag-shortest-paths) |
| Custos negativos, ou você não sabe se há um ciclo | Bellman-Ford |

## Trade-offs

- **Lento no pior caso**: não use se o Dijkstra servir.
- **Ele diz que há um ciclo, e não qual**: guarde de onde cada um veio, e ande para trás a partir do último que mudou.
- **Só ciclos que podem ser alcançados do começo**: para procurar um no grafo inteiro, comece com todas as distâncias em 0.
- **Números decimais**: pequenos erros de arredondamento podem parecer um ciclo negativo minúsculo. Use números inteiros, ou uma melhora mínima.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.4 "Shortest Paths", the Bellman-Ford algorithm (Proposition X through negative-cycle detection), pp. 671-679 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 22.1 "The Bellman-Ford Algorithm", pp. 612-616 — book
- [Princeton Algorithms, 4th Ed. — Shortest Paths (companion site)](https://algs4.cs.princeton.edu/44sp/) — doc
- [Introduction to Algorithms, 4th Edition (MIT Press)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
