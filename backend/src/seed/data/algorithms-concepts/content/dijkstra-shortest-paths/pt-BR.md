---
version: 1.1
updatedAt: 2026-12-24
title: "Algoritmo de Dijkstra: BFS Generalizado para Grafos Ponderados"
description: "O caminho mais curto até 50 mil lugares levou 13 ms com um heap e 1,6 segundo sem ele. Como escolher sempre o mais próximo, por que anotações antigas ficam na fila, e o que um custo negativo causa."
---
## Objetivo

Qual é o caminho mais curto quando cada estrada tem um **comprimento diferente**? Menos estradas não quer dizer menos distância. O algoritmo de Dijkstra acha o caminho mais curto de um lugar até **todos** os outros. Medido no Java 25, com 5 estradas por lugar:

| Lugares | Procurando o mais próximo em uma lista | Com um heap |
|---|---|---|
| 10 mil | 103 ms | 2 ms |
| 50 mil | 1.568 ms | **13 ms** |
| 1 milhão | não medido | 990 ms |

Esta lição mostra como ele funciona, um detalhe da fila que confunde muita gente, e por que nenhum custo pode ser negativo.

## Casos de Uso

- Rotas em mapas e em jogos.
- Escolher o caminho dos pacotes em uma rede, como faz o OSPF.
- Qualquer problema de "menor custo total" feito de passos.

## Aprofundamento

### Sempre o mais próximo

1. O começo tem distância 0. Os outros, infinita.
2. Pegue o lugar mais próximo ainda não terminado. A distância dele é **definitiva**.
3. Para cada vizinho, veja se passar por aqui é melhor. Se for, anote.
4. Repita.

Por que é definitiva? Qualquer outro caminho teria que passar por um lugar que já está mais longe. E nenhuma estrada subtrai distância.

```java
record Edge(int to, int cost) {}
record Stop(int place, long distance) {}

static long[] dijkstra(List<List<Edge>> graph, int start) {
    long[] best = new long[graph.size()];
    Arrays.fill(best, Long.MAX_VALUE);       // not reached yet
    var queue = new PriorityQueue<Stop>(Comparator.comparingLong(Stop::distance));
    best[start] = 0;
    queue.add(new Stop(start, 0));
    while (!queue.isEmpty()) {
        Stop now = queue.remove();
        if (now.distance() > best[now.place()]) continue;   // old: a better one was found
        for (Edge e : graph.get(now.place())) {
            long distance = now.distance() + e.cost();
            if (distance < best[e.to()]) {
                best[e.to()] = distance;
                queue.add(new Stop(e.to(), distance));
            }
        }
    }
    return best;
}
```

### Veja acontecer

As estradas: A-B 4, A-C 1, C-B 2, C-D 5, B-D 1, B-E 6, D-E 2.

```viz
type: graph
node A A 0 1
node C C 1 0
node B B 1 2
node D D 2 1
node E E 3 1
edge A B directed
edge A C directed
edge C B directed
edge C D directed
edge B D directed
edge B E directed
edge D E directed
---
visit A | A é o mais próximo: 0 é definitivo.
mark B | B: 0 + 4 = 4.
mark C | C: 0 + 1 = 1.
traverse A C | O melhor caminho para C vem de A.
visit C | C é o mais próximo: 1 é definitivo.
mark B | B: 1 + 2 = 3, melhor que 4.
mark D | D: 1 + 5 = 6.
traverse C B | O melhor caminho para B vem de C.
visit B | B é o mais próximo: 3 é definitivo.
mark D | D: 3 + 1 = 4, melhor que 6.
mark E | E: 3 + 6 = 9.
mark B | Uma anotação antiga de B, com 4: ignore.
traverse B D | O melhor caminho para D vem de B.
visit D | D é o mais próximo: 4 é definitivo.
mark E | E: 4 + 2 = 6, melhor que 9.
mark D | Uma anotação antiga de D, com 6: ignore.
traverse D E | O melhor caminho para E vem de D.
visit E | E é o mais próximo: 6 é definitivo.
mark E | Uma anotação antiga de E, com 9: ignore.
```

A estrada direta de A até B custa 4. Passar por C custa 3.

### Anotações antigas na fila

Quando acha um caminho melhor até B, o código **não** muda a anotação que já estava na fila. A `PriorityQueue` não permite isso. Ele adiciona outra. A boa sai primeiro, e, quando a antiga sai, a linha com `continue` a joga fora.

Se você esquecer essa linha, o resultado continua certo, mas o programa repete trabalho.

### Um custo negativo quebra o raciocínio

"Definitiva" só é verdade se nenhuma estrada subtrai. Com um custo negativo, um caminho mais longo pode ficar mais curto depois. A versão de muitos livros, que nunca volta a um lugar terminado, dá uma resposta **errada**.

A versão acima volta, e acerta se não há um ciclo negativo. Mas o preço pode ser terrível. Montei casos ruins:

| Lugares | Vezes que o código processou um lugar |
|---|---|
| 21 | 3.070 |
| 31 | 98.302 |
| 41 | **3.145.726** |

Cada 10 lugares multiplicam o trabalho por 32. Para custos negativos, use o [Bellman-Ford](bellman-ford-shortest-paths).

### O caminho, e não só a distância

Como na [BFS](breadth-first-search), guarde de onde cada um veio, no momento em que a distância melhora. No fim, ande para trás.

## Trade-offs

- **Se todos os custos são iguais, use BFS**: ela dá a mesma resposta, e não precisa de heap.
- **Um único destino**: pare quando ele **sair** da fila. Quando entra, a distância ainda pode melhorar.
- **Mapas**: o Dijkstra vai em todas as direções. O **A\*** soma uma estimativa do que falta, como a linha reta, e olha muito menos lugares.
- **Use `long`**: com `int`, a soma de muitas estradas pode estourar e ficar negativa.
- **Entre todos os pares**: rode uma vez por lugar, ou veja o [Floyd-Warshall](floyd-warshall-all-pairs-shortest-paths).

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 4.4 "Shortest Paths", "Dijkstra's algorithm", pp. 652-657 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 22 "Single-Source Shortest Paths" (Relaxation, pp. 609-611) e Seção 22.3 "Dijkstra's Algorithm", pp. 620-624 — book
- [Princeton Algorithms, 4th Ed. — Shortest Paths (companion site)](https://algs4.cs.princeton.edu/44sp/) — doc
- [Introduction to Algorithms, 4th Edition (MIT Press)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
