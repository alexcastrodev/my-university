---
version: 1.1
updatedAt: 2026-12-24
title: "Minimum Spanning Trees: A Propriedade do Corte, Prim e Kruskal"
description: "Ligar 1.000 casas com cabo, uma depois da outra, usou 521 km. A árvore geradora mínima usou 20,8 km. Por que pegar sempre o mais barato funciona aqui, e os dois jeitos de fazer."
---
## Objetivo

São 1.000 casas em lugares aleatórios, em uma área de 1 km por 1 km. Você precisa ligar todas com cabo. Quanto cabo?

| Como | Cabo |
|---|---|
| Todas direto à primeira casa | 644 km |
| Cada uma à próxima da lista | 521 km |
| Árvore geradora mínima | **20,8 km** |

A **árvore geradora mínima** liga tudo pelo menor custo total. Havia 499.500 cabos possíveis, e ela escolheu 999. O cálculo levou 61 ms no Java 25.

Esta lição mostra a ideia por trás, e os dois algoritmos clássicos.

## Casos de Uso

- Redes de energia, água ou fibra.
- Agrupar itens parecidos: faça a árvore e corte as ligações mais caras.
- Uma aproximação rápida para problemas de rota mais difíceis.

## Aprofundamento

### Por que uma árvore

Se há um círculo, você pode tirar uma ligação dele, e tudo continua ligado, por menos. Então a resposta mais barata nunca tem círculos. Ligar n lugares sem círculo usa exatamente **n - 1** ligações.

### A regra que permite escolher sem arrependimento

Separe os lugares em dois lados, de qualquer jeito. Entre todas as ligações que cruzam de um lado para o outro, a **mais barata** pode ser escolhida sem medo.

O motivo: alguma ligação precisa cruzar. Se você tivesse usado uma mais cara, trocá-la pela mais barata ainda ligaria tudo, e custaria menos.

É raro que "pegar sempre o mais barato" dê a melhor resposta. Aqui dá, e essa regra é a prova.

### Kruskal: do cabo mais barato ao mais caro

Ordene todos os cabos. Pegue um por vez. Se ele liga duas partes que ainda estavam separadas, escolha. Se não, ele fecharia um círculo: pule.

Para saber se estão separadas, use o [union-find](union-find-disjoint-sets):

```java
record Cable(int a, int b, int cost) {}

static List<Cable> kruskal(int places, List<Cable> cables) {
    var sorted = new ArrayList<>(cables);
    sorted.sort(Comparator.comparingInt(Cable::cost));
    var groups = new UnionFind(places);
    var chosen = new ArrayList<Cable>();
    for (Cable c : sorted)
        if (groups.union(c.a(), c.b())) chosen.add(c);   // false: it would close a circle
    return chosen;   // places - 1 cables, if everything can be connected
}
```

```viz
type: graph
node A A 0 1
node C C 1 0
node B B 1 2
node D D 2 1
node E E 3 1
edge A B
edge A C
edge B C
edge B D
edge C D
edge C E
edge D E
---
traverse B C | B-C custa 1: escolha. Total 1.
traverse A C | A-C custa 2: escolha. Total 3.
traverse D E | D-E custa 3: escolha. Total 6.
mark A | A-B custa 4, mas os dois já estão ligados: pule.
traverse B D | B-D custa 5: escolha. Total 11.
mark C | C-D custa 8, mas os dois já estão ligados: pule.
mark C | C-E custa 9, mas os dois já estão ligados: pule.
```

### Prim: crescendo a partir de um lugar

Comece em qualquer lugar. A cada passo, escolha a ligação mais barata que vai de **dentro para fora**. Um [heap](binary-heaps-and-heapsort) diz qual é.

```java
record Edge(int to, int cost) {}

static long prim(List<List<Edge>> graph) {   // the total cost
    var inside = new boolean[graph.size()];
    var queue = new PriorityQueue<Edge>(Comparator.comparingInt(Edge::cost));
    queue.add(new Edge(0, 0));
    long total = 0;
    while (!queue.isEmpty()) {
        Edge e = queue.remove();
        if (inside[e.to()]) continue;        // it was reached by a cheaper one
        inside[e.to()] = true;
        total += e.cost();
        for (Edge next : graph.get(e.to())) if (!inside[next.to()]) queue.add(next);
    }
    return total;
}
```

### Qual é mais rápido

| Grafo | Kruskal | Prim, com heap |
|---|---|---|
| 1.000 lugares, todos ligados a todos | 61 ms | 161 ms |
| 200 mil lugares, 800 mil ligações | 80 ms | 366 ms |

Nestes testes, o Kruskal ganhou nos dois. Os livros costumam recomendar o Prim quando tudo está ligado a tudo, mas em uma versão com array no lugar do heap. Essa eu não medi. Se os seus dados já são uma lista de ligações, comece pelo Kruskal.

## Trade-offs

- **Não é o caminho mais curto**: entre duas casas, o caminho pela árvore pode ser longo. Para isso, use o [Dijkstra](dijkstra-shortest-paths).
- **Uma falha separa a rede**: uma árvore não tem caminho de reserva. Redes reais pagam por algumas ligações a mais.
- **Ela pode não existir**: se não há como ligar tudo, o Kruskal dá menos de n - 1 ligações. Confira isso.
- **Empates**: pode haver várias respostas com o mesmo custo. Custos negativos também funcionam.
- **Criar pontos novos**: um ponto de encontro entre as casas poderia economizar ainda mais. Esse é outro problema, muito mais difícil.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 4.3 "Minimum Spanning Trees," pp. 604-629 — doc
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 21 "Minimum Spanning Trees," pp. 585-601 — doc
