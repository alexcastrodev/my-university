---
version: 1.2
updatedAt: 2026-12-24
title: "Componentes Fortemente Conexos: Duas Passadas de DFS com o Algoritmo de Kosaraju"
description: "Com 1 milhão de lugares e 1 milhão de ligações aleatórias, o maior grupo em que todos alcançam todos tinha 357. Dobrando as ligações, tinha 635 mil. Como achar esses grupos com duas buscas."
---
## Objetivo

Em um grafo com direção, poder ir não quer dizer poder voltar. Um **componente fortemente conexo** é um grupo em que todos alcançam todos, na ida e na volta.

Criei 1 milhão de lugares e sorteei ligações. No Java 25:

| Ligações | Maior grupo | Tempo para achar todos |
|---|---|---|
| 500 mil | 2 | 154 ms |
| 1 milhão | 357 | 301 ms |
| 2 milhões | **635.746** | 676 ms |
| 4 milhões | 960.925 | 1.161 ms |

Entre 1 e 2 milhões, um grupo gigante aparece de repente. É o que acontece com as dependências em um sistema que cresce sem cuidado: um dia, tudo depende de tudo.

Esta lição mostra como achar os grupos em tempo linear, com duas buscas.

## Casos de Uso

- Achar quais módulos dependem uns dos outros em círculo, e precisam ser separados ou juntados.
- Ver quais serviços caem juntos se um cair.
- Simplificar um grafo antes de usar outro algoritmo.

## Aprofundamento

### O que é um grupo

```mermaid
graph LR
  subgraph G1["Grupo 1"]
    A --> B --> C --> A
  end
  subgraph G2["Grupo 2"]
    D --> E --> D
  end
  G3["F (sozinho)"]
  C --> D
  E --> G3
```

De A você chega a D, mas de D não volta. Então estão em grupos diferentes. O F é um grupo de um só.

Se você olhar cada grupo como um único ponto, **não sobra nenhum ciclo**. Se houvesse um ciclo entre dois grupos, todos alcançariam todos, e eles seriam um grupo só.

### O jeito óbvio

Busque a partir de cada lugar, e compare quem alcança quem. Com 4 mil lugares, levou 284 ms. O algoritmo abaixo levou 0,5 ms. Dobrando os lugares, o jeito óbvio demorou 4 vezes mais.

### Duas buscas

É o algoritmo de Kosaraju:

1. Faça uma [busca em profundidade](depth-first-search), e anote os lugares na ordem em que **terminam**.
2. Inverta todas as ligações.
3. Percorra a lista do último para o primeiro. A partir de cada um ainda não pintado, busque no grafo invertido. Tudo o que ele alcança é um grupo.

```java
static int[] groups(List<List<Integer>> graph) {
    int n = graph.size();
    var reversed = new ArrayList<List<Integer>>();
    for (int i = 0; i < n; i++) reversed.add(new ArrayList<>());
    for (int a = 0; a < n; a++) for (int b : graph.get(a)) reversed.get(b).add(a);

    var seen = new boolean[n];
    var finished = new ArrayList<Integer>();
    for (int i = 0; i < n; i++) if (!seen[i]) finish(graph, i, seen, finished);

    int[] group = new int[n];
    Arrays.fill(group, -1);
    int count = 0;
    for (int i : finished.reversed())        // from the last to finish to the first
        if (group[i] == -1) paint(reversed, i, group, count++);
    return group;
}

static void finish(List<List<Integer>> graph, int now, boolean[] seen, List<Integer> finished) {
    seen[now] = true;
    for (int next : graph.get(now)) if (!seen[next]) finish(graph, next, seen, finished);
    finished.add(now);
}

static void paint(List<List<Integer>> graph, int now, int[] group, int number) {
    group[now] = number;
    for (int next : graph.get(now)) if (group[next] == -1) paint(graph, next, group, number);
}
```

### Por que funciona

O último a terminar está em um grupo que nenhum outro grupo alcança. No desenho, é o grupo 1.

Inverter as ligações não muda os grupos: se havia ida e volta, continua havendo. Mas as setas **entre** grupos mudam de direção. O grupo 1 apontava para o grupo 2, e agora é o contrário. Então, começando no grupo 1, a busca não consegue sair dele. Ela pinta exatamente o grupo, e para.

Depois vem o próximo da lista, e os grupos já pintados funcionam como uma parede.

### Como usar a resposta

- **Dois módulos com o mesmo número**: eles dependem um do outro em círculo.
- **Todos os grupos com 1 item**: não há ciclo. Você pode usar a [ordenação topológica](topological-sort).
- **Com este código, os números dos grupos já estão em ordem**: o grupo 0 vem antes dos grupos para os quais aponta.

## Trade-offs

- **Recursão**: com 1 milhão de lugares, precisei dar à thread uma pilha muito grande. Em código real, use a versão com pilha própria.
- **Algoritmo de Tarjan**: faz tudo em uma única busca, sem inverter o grafo. É mais rápido e usa menos memória, mas é mais difícil de entender.
- **Só para ligações com direção**: sem direção, ir é o mesmo que voltar. Basta uma busca simples ou o [union-find](union-find-disjoint-sets).
- **Ele diz quem está no círculo, e não qual ligação tirar**: essa escolha depende do projeto.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.2 "Directed Graphs", "Strong components" (Kosaraju's algorithm), pp. 586-591 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 20.5 "Strongly connected components", pp. 577-580 — book
- [Princeton Algorithms, 4th Ed. — KosarajuSCC.java (companion site)](https://algs4.cs.princeton.edu/42digraph/KosarajuSharirSCC.java.html) — doc
