---
version: 1.1
updatedAt: 2026-12-24
title: "Busca em Largura (BFS)"
description: "Em uma grade de só 144 lugares, marcar os visitados no momento errado pôs 2,7 milhões de itens na fila em vez de 143. Como achar o caminho com menos passos, e a linha que faz a diferença."
---
## Objetivo

Qual é o caminho com **menos passos** entre dois lugares? A busca em largura (**BFS**) responde andando em círculos para fora: primeiro tudo a 1 passo, depois tudo a 2 passos, e assim por diante. Quando ela chega ao destino, não havia caminho mais curto.

Em uma grade de 1.000 por 1.000 lugares, ela calculou a distância até todos em 65 ms, no Java 25.

Mas uma linha no lugar errado estraga tudo. Em uma grade pequena, de 12 por 12:

| Quando você marca como visitado | Itens que entraram na fila |
|---|---|
| Quando **entra** na fila | 143 |
| Quando sai da fila | **2.704.154** |

Esta lição mostra como ela funciona, como recuperar o caminho, e por que isso acontece.

## Casos de Uso

- O menor número de conexões entre duas pessoas, ou entre dois aeroportos.
- A saída de um labirinto, ou o movimento de uma peça em um jogo.
- Seguir links, começando pelos mais próximos.

## Aprofundamento

### Uma fila e nada mais

Quem entra primeiro sai primeiro. Isso basta para visitar por distância: os que estão a 2 passos só entram depois de todos os que estão a 1.

```java
static int[] distances(List<List<Integer>> graph, int start) {
    int[] distance = new int[graph.size()];
    Arrays.fill(distance, -1);          // -1: not reached yet
    var queue = new ArrayDeque<Integer>();
    distance[start] = 0;
    queue.add(start);
    while (!queue.isEmpty()) {
        int now = queue.remove();
        for (int next : graph.get(now))
            if (distance[next] == -1) {
                distance[next] = distance[now] + 1;   // mark when it ENTERS the queue
                queue.add(next);
            }
    }
    return distance;
}
```

`graph.get(3)` é a lista dos vizinhos do lugar 3.

### Veja acontecer

```viz
type: graph
node A A 0 1
node B B 1 0
node C C 1 2
node D D 2 1
node E E 3 0
node F F 3 2
edge A B
edge A C
edge B D
edge C D
edge B E
edge D F
edge E F
---
visit A | A sai da fila, na distância 0.
traverse A B | B é novo: distância 1, e entra na fila.
traverse A C | C é novo: distância 1, e entra na fila.
visit B | B sai da fila, na distância 1.
traverse B D | D é novo: distância 2, e entra na fila.
traverse B E | E é novo: distância 2, e entra na fila.
visit C | C sai da fila, na distância 1.
visit D | D sai da fila, na distância 2.
traverse D F | F é novo: distância 3, e entra na fila.
visit E | E sai da fila, na distância 2.
visit F | F sai da fila, na distância 3.
```

O D tem dois caminhos do mesmo tamanho, por B e por C. O primeiro que chega ganha, e o outro encontra o D já marcado.

### A linha no lugar errado

Se você só marca quando o item **sai** da fila, ele entra de novo cada vez que um vizinho o vê. E cada cópia põe novas cópias. Em uma grade, o número de cópias é o número de caminhos diferentes, e isso explode.

O resultado ainda estaria certo. O programa só fica muito mais lento, e um dia a memória acaba. Em um teste com 10 lugares ninguém percebe.

### Recuperar o caminho

Guarde **de onde cada um veio**. No fim, ande para trás a partir do destino:

```java
static List<Integer> shortestPath(List<List<Integer>> graph, int start, int end) {
    int[] from = new int[graph.size()];
    Arrays.fill(from, -1);
    from[start] = start;
    var queue = new ArrayDeque<Integer>(List.of(start));
    while (!queue.isEmpty() && from[end] == -1) {
        int now = queue.remove();
        for (int next : graph.get(now))
            if (from[next] == -1) { from[next] = now; queue.add(next); }
    }
    if (from[end] == -1) return List.of();   // there is no path
    var path = new ArrayList<Integer>();
    for (int n = end; n != start; n = from[n]) path.add(n);
    path.add(start);
    return path.reversed();
}
```

Ela também para assim que chega ao destino.

### Comparada com a profundidade

A [busca em profundidade](depth-first-search) também chega a tudo, mas não acha o caminho mais curto. Na mesma grade de 1 milhão, ela chegou ao vizinho do lado depois de **999.999 passos**. A BFS, depois de 1.

## Trade-offs

- **Todos os passos precisam custar o mesmo**: com estradas de comprimentos diferentes, menos passos não é menos distância. Use o [Dijkstra](dijkstra-shortest-paths).
- **Memória**: a fila guarda um círculo inteiro por vez. Em uma rede em que cada pessoa conhece 100, o terceiro círculo já pode ter 1 milhão.
- **Um único destino**: buscar das duas pontas ao mesmo tempo, até elas se encontrarem, visita muito menos lugares.
- **De vários pontos de partida**: ponha todos na fila no começo, com distância 0. Isso dá a distância até o mais próximo.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 4.1 "Undirected Graphs", "Breadth-first search", pp. 538-541 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 20 "Elementary Graph Algorithms", Seção 20.2, pp. 554-561 — book
- [Princeton Algorithms, 4th Ed. — Undirected Graphs (companion site)](https://algs4.cs.princeton.edu/41graph/) — doc
