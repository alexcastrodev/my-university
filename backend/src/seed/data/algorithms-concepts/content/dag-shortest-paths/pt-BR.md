---
version: 1.1
updatedAt: 2026-12-24
title: "Caminhos Mais Curtos em um DAG: Ordem Topológica Supera Priority Queue"
description: "Em um grafo sem ciclos, os caminhos mais curtos até 1 milhão de lugares levaram 36 ms, e o Dijkstra, 823 ms. Basta uma passada na ordem certa. E a mesma ideia diz quais tarefas podem atrasar um projeto."
---
## Objetivo

Se um grafo não tem ciclos, achar o caminho mais curto fica muito mais fácil. Com 1 milhão de lugares e 6 milhões de ligações, no Java 25:

| Como | Tempo |
|---|---|
| [Dijkstra](dijkstra-shortest-paths) | 823 ms |
| Uma passada em ordem topológica | **36 ms** |

Se a ordem ainda não está pronta, calculá-la leva mais 139 ms. Ainda é muito menos.

Um grafo com direção e sem ciclos se chama **DAG**. Tarefas com dependências sempre formam um. Por isso a pergunta mais útil aqui costuma ser a contrária, o caminho **mais longo**: quantos dias leva o projeto, e quais tarefas não podem atrasar?

## Casos de Uso

- O tempo mínimo de um projeto, de um build, ou de um pipeline de dados.
- Descobrir qual etapa acelerar primeiro.
- Caminhos mais curtos quando alguns custos são negativos, sem ciclos.

## Aprofundamento

### Uma passada basta

Faça a [ordenação topológica](topological-sort). Nessa ordem, quando você chega a um lugar, **todas** as ligações que chegam nele já foram olhadas. Então a distância dele é definitiva. Não é preciso um heap para escolher o mais próximo, nem repetir nada.

```java
record Edge(int to, int cost) {}

static long[] fromStart(List<List<Edge>> graph, List<Integer> order, int start) {
    long[] best = new long[graph.size()];
    Arrays.fill(best, Long.MAX_VALUE);       // not reached
    best[start] = 0;
    for (int now : order) {                  // the topological order
        if (best[now] == Long.MAX_VALUE) continue;
        for (Edge e : graph.get(now))
            best[e.to()] = Math.min(best[e.to()], best[now] + e.cost());
    }
    return best;
}
```

Custos negativos não causam problema. O Dijkstra precisa de custos que nunca subtraem porque termina um lugar antes de ver todas as ligações. Aqui, tudo já foi visto.

### O projeto

Construir uma casa pequena. Cada tarefa tem uma duração, e espera por outras:

| Tarefa | Dias | Espera por |
|---|---|---|
| Fundação | 5 | |
| Paredes | 10 | Fundação |
| Elétrica | 4 | Paredes |
| Hidráulica | 6 | Paredes |
| Pintura | 3 | Elétrica, Hidráulica |

```mermaid
graph LR
  F["Fundação (5)"] --> P["Paredes (10)"]
  P --> E["Elétrica (4)"]
  P --> H["Hidráulica (6)"]
  E --> T["Pintura (3)"]
  H --> T
```

O caminho mais longo é Fundação, Paredes, Hidráulica, Pintura: 5 + 10 + 6 + 3 = **24 dias**. É o **caminho crítico**. Se qualquer uma dessas tarefas atrasar 1 dia, o projeto inteiro atrasa 1 dia.

A elétrica não está nele. Ela pode atrasar 2 dias, e ninguém percebe.

### O código

```java
static List<Integer> criticalPath(List<List<Integer>> graph, int[] days, List<Integer> order) {
    int n = days.length;
    long[] start = new long[n];              // the earliest day each task can start
    int[] waitsFor = new int[n];
    Arrays.fill(waitsFor, -1);
    int last = order.getFirst();
    for (int now : order) {
        long end = start[now] + days[now];
        if (end > start[last] + days[last]) last = now;
        for (int next : graph.get(now))
            if (end > start[next]) { start[next] = end; waitsFor[next] = now; }
    }
    var path = new ArrayList<Integer>();
    for (int t = last; t != -1; t = waitsFor[t]) path.add(t);
    return path.reversed();
}
```

Para cada tarefa, `start` guarda o fim mais tarde entre as que ela espera. `waitsFor` diz qual foi. No fim, ande para trás a partir da última a terminar.

### O que fazer com a resposta

Acelerar uma tarefa que **não** está no caminho crítico não ganha nada. Se a elétrica levasse 1 dia em vez de 4, a casa ainda levaria 24 dias. Em um build é igual: olhe o caminho crítico antes de otimizar.

E, quando você encurta o caminho crítico, outro pode virar o mais longo. Calcule de novo.

## Trade-offs

- **Sem ciclos, sempre**: com um ciclo não há ordem. A própria ordenação topológica acha o problema.
- **O caminho mais longo só é fácil aqui**: em um grafo com ciclos, achar o caminho mais longo sem repetir lugares é um problema sem solução rápida conhecida. Veja [P e NP](p-vs-np-and-reducibility).
- **Ele supõe gente ilimitada**: duas tarefas sem dependência rodam ao mesmo tempo. Se a mesma pessoa faz as duas, demora mais.
- **Durações são estimativas**: uma tarefa quase crítica pode virar crítica com um atraso pequeno.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 4.4 "Shortest Paths", "Shortest paths in edge-weighted DAGs" (Algoritmo 4.10) e "Longest paths" (Proposição T), pp. 658-663 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Seção 22.2 "Single-source shortest paths in directed acyclic graphs", pp. 616-619 — book
- [Princeton Algorithms, 4th Ed. — Shortest Paths (companion site)](https://algs4.cs.princeton.edu/44sp/) — doc
- [Introduction to Algorithms, 4th Edition (MIT Press)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
