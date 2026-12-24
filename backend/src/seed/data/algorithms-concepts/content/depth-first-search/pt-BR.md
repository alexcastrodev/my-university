---
version: 1.1
updatedAt: 2026-12-24
title: "Depth-First Search: Travessia Recursiva, Componentes e Classificação de Arestas"
description: "Um caminho com 200 mil lugares derrubou a busca recursiva com StackOverflowError. A versão com pilha própria levou 1,4 ms. Como ir o mais fundo possível, contar partes separadas, e achar ciclos."
---
## Objetivo

A busca em profundidade (**DFS**) explora como alguém em um labirinto: segue um caminho até o fim, volta à última bifurcação, e tenta outro. Em código, é um método que chama a si mesmo, com 3 linhas.

Essas 3 linhas têm uma armadilha. Em um grafo que é uma linha com 200 mil lugares, no Java 25:

| Versão | Resultado |
|---|---|
| Recursiva | **StackOverflowError** |
| Com pilha própria | 1,4 ms |

Esta lição mostra as duas versões, e duas coisas que a DFS faz muito bem: contar partes separadas e achar ciclos.

## Casos de Uso

- Contar quantas partes separadas uma rede tem.
- Descobrir dependências circulares entre módulos.
- Percorrer pastas dentro de pastas.
- Ser a base de outros algoritmos, como os [componentes fortemente conexos](strongly-connected-components).

## Aprofundamento

### Ir o mais fundo possível

```java
static void visit(List<List<Integer>> graph, int now, boolean[] seen) {
    seen[now] = true;
    for (int next : graph.get(now))
        if (!seen[next]) visit(graph, next, seen);
}

static int countParts(List<List<Integer>> graph) {
    var seen = new boolean[graph.size()];
    int parts = 0;
    for (int i = 0; i < graph.size(); i++)
        if (!seen[i]) { parts++; visit(graph, i, seen); }
    return parts;
}
```

O `visit` marca tudo o que consegue alcançar. O `countParts` recomeça do primeiro ainda não visto. Cada novo começo é uma parte separada.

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
visit A | Entre em A.
traverse A B | B é novo: vá para lá agora mesmo.
visit B | Entre em B.
traverse B D | D é novo: vá para lá agora mesmo.
visit D | Entre em D.
traverse D C | C é novo: vá para lá agora mesmo.
visit C | Entre em C.
mark D | C terminou: de volta a D.
traverse D F | F é novo: vá para lá agora mesmo.
visit F | Entre em F.
traverse F E | E é novo: vá para lá agora mesmo.
visit E | Entre em E.
mark F | E terminou: de volta a F.
mark D | F terminou: de volta a D.
mark B | D terminou: de volta a B.
mark A | B terminou: de volta a A.
```

Compare com a [BFS](breadth-first-search) no mesmo grafo: lá, o A visitou B e C antes de seguir. Aqui, só se volta ao A quando não há nada novo.

### Sem recursão

Cada chamada usa um pedaço da pilha da thread, que é pequena. Em um grafo que vem de fora, você não controla a profundidade. Então tenha a sua própria pilha, na memória comum:

```java
static void visitWithStack(List<List<Integer>> graph, int start, boolean[] seen) {
    var stack = new ArrayDeque<Integer>();
    stack.push(start);
    while (!stack.isEmpty()) {
        int now = stack.pop();
        if (seen[now]) continue;
        seen[now] = true;
        for (int next : graph.get(now))
            if (!seen[next]) stack.push(next);
    }
}
```

Aqui a marca é feita ao **sair** da pilha, e isso é de propósito: assim ela vai fundo, como na recursão. Um lugar pode entrar mais de uma vez, mas só uma vez para cada ligação, então não há explosão.

### Achar um ciclo

Um ciclo é um caminho que volta a si mesmo. Dizer "já estive aqui" não basta: dois caminhos diferentes podem chegar ao mesmo lugar, sem nenhum ciclo. O que importa é se aquele lugar está no **caminho atual**. Por isso são três estados:

```java
static final int NEW = 0, OPEN = 1, DONE = 2;

static boolean hasCycle(List<List<Integer>> graph) {
    int[] state = new int[graph.size()];
    for (int i = 0; i < graph.size(); i++)
        if (state[i] == NEW && cycleFrom(graph, i, state)) return true;
    return false;
}

static boolean cycleFrom(List<List<Integer>> graph, int now, int[] state) {
    state[now] = OPEN;                       // it is on the current path
    for (int next : graph.get(now)) {
        if (state[next] == OPEN) return true;    // we came back to the path
        if (state[next] == NEW && cycleFrom(graph, next, state)) return true;
    }
    state[now] = DONE;                       // left the path, without a cycle
    return false;
}
```

- `NEW`: nunca visto.
- `OPEN`: está no caminho do começo até aqui.
- `DONE`: ele e tudo depois dele já foram conferidos.

Se você encontra um `OPEN`, voltou ao próprio caminho: é um ciclo.

### Qual escolher

| Pergunta | Use |
|---|---|
| Qual caminho tem menos passos? | [BFS](breadth-first-search) |
| Dá para chegar lá? | Qualquer uma |
| Existe um ciclo? Em que ordem faço as coisas? | DFS, ou [ordenação topológica](topological-sort) |
| Tentar todas as possibilidades | DFS, com [backtracking](backtracking) |

## Trade-offs

- **Ela não acha o caminho mais curto**: ela acha um, que pode ser enorme.
- **A recursão é mais clara, a pilha é mais segura**: use recursão quando a profundidade é conhecida e pequena.
- **Memória**: a DFS guarda o caminho atual, e a BFS guarda um círculo inteiro. Em grafos largos, a DFS usa menos.
- **Ligações nos dois sentidos**: em um grafo sem direção, ir a um vizinho e voltar não é um ciclo. O código acima é para ligações com direção.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 4.1 "Undirected Graphs", "Depth-first search" e "Connected components", pp. 530-537, 543-547 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 20 "Elementary Graph Algorithms", Seção 20.3 "Depth-first search", pp. 563-572 — book
- [Princeton Algorithms, 4th Ed. — Undirected Graphs (companion site)](https://algs4.cs.princeton.edu/41graph/) — doc
