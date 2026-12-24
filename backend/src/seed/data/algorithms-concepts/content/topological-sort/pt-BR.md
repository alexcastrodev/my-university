---
version: 1.1
updatedAt: 2026-12-24
title: "Topological Sort: Ordenando um DAG via Tempos de Término do DFS"
description: "100 mil tarefas com 300 mil dependências foram postas em ordem em 7 ms, e poderiam ser feitas em só 21 rodadas. Como achar uma ordem válida, como descobrir um ciclo, e o que pode rodar ao mesmo tempo."
---
## Objetivo

Você tem tarefas, e algumas só podem começar depois de outras. Em que ordem fazer? A **ordenação topológica** dá uma ordem em que ninguém vem antes daquilo de que depende.

Em um teste com 100 mil tarefas e 300 mil dependências, no Java 25, a ordem saiu em **7 ms**. E mostrou mais uma coisa: com gente suficiente, tudo ficaria pronto em só **21 rodadas**.

Esta lição mostra como achar a ordem, o que acontece quando há um ciclo, e como descobrir as rodadas.

## Casos de Uso

- Compilar os módulos de um projeto, como fazem o Maven e o Gradle.
- Aplicar migrações de banco de dados que dependem umas das outras.
- Recalcular as células de uma planilha.
- Escolher a ordem das matérias de um curso.

## Aprofundamento

### Comece por quem não espera nada

1. Conte quantas cada tarefa está esperando.
2. As que esperam 0 estão prontas. Ponha em uma fila.
3. Tire uma. Cada tarefa que dependia dela agora espera uma a menos. Se chegou a 0, está pronta.

```java
static List<Integer> order(List<List<Integer>> graph) {   // a -> b: a comes before b
    int n = graph.size();
    int[] waiting = new int[n];              // how many each one still waits for
    for (var targets : graph) for (int b : targets) waiting[b]++;

    var ready = new ArrayDeque<Integer>();
    for (int i = 0; i < n; i++) if (waiting[i] == 0) ready.add(i);

    var order = new ArrayList<Integer>();
    while (!ready.isEmpty()) {
        int now = ready.remove();
        order.add(now);
        for (int b : graph.get(now)) if (--waiting[b] == 0) ready.add(b);
    }
    if (order.size() < n) throw new IllegalArgumentException("there is a cycle");
    return order;
}
```

É o algoritmo de Kahn, de 1962. Cada tarefa e cada dependência são olhadas uma vez.

### Veja acontecer

```viz
type: graph
node 0 acordar 0 1
node 1 banho 1 0
node 2 café 1 2
node 3 vestir 2 0
node 4 sair 3 1
edge 0 1 directed
edge 0 2 directed
edge 1 3 directed
edge 3 4 directed
edge 2 4 directed
---
visit 0 | acordar não espera nada: é o número 1.
traverse 0 1 | banho está livre agora.
traverse 0 2 | café está livre agora.
visit 1 | banho não espera nada: é o número 2.
traverse 1 3 | vestir está livre agora.
visit 2 | café não espera nada: é o número 3.
traverse 2 4 | sair ainda espera 1.
visit 3 | vestir não espera nada: é o número 4.
traverse 3 4 | sair está livre agora.
visit 4 | sair não espera nada: é o número 5.
```

Há mais de uma resposta certa: o café poderia vir antes do banho. Se você precisa que o resultado seja sempre o mesmo, troque a fila por uma `PriorityQueue`.

### Quando há um ciclo

A espera B, e B espera A. Nenhuma das duas chega a 0. A fila acaba, e sobram tarefas. Por isso o código compara o tamanho no fim.

Não pule essa conferência. Sem ela, a resposta sai **incompleta**, sem nenhum erro, e as tarefas que faltam são exatamente as que têm problema.

Para dizer **quais** tarefas formam o ciclo, use os [componentes fortemente conexos](strongly-connected-components).

### O que pode rodar ao mesmo tempo

Em cada rodada, faça **tudo** o que está pronto. No teste:

| | |
|---|---|
| Tarefas | 100.000 |
| Rodadas | 21 |
| Prontas na primeira rodada | 16.602 |

O número de rodadas é o tamanho da maior corrente de dependências. Nenhum número de máquinas o diminui. Para acelerar um build, quebre a corrente mais longa.

### Outro jeito

A [busca em profundidade](depth-first-search) também dá a ordem: anote cada tarefa quando ela **termina**, e inverta a lista no fim. Uma tarefa só termina depois de tudo que depende dela, então na lista invertida ela vem antes. É preciso conferir ciclos à parte.

## Trade-offs

- **Só funciona sem ciclos**: um ciclo não tem ordem válida. É um problema para corrigir nos dados.
- **Ela não sabe quanto cada tarefa demora**: ela dá uma ordem, e não o melhor plano. Para o caminho crítico, veja [caminhos mais curtos em DAGs](dag-shortest-paths).
- **Direção**: "a antes de b" e "a depende de b" são setas opostas. É o erro mais comum. Teste com 2 tarefas.
- **Poucas mudanças**: se o grafo muda o tempo todo, calcular tudo de novo a cada vez pode ser desperdício. Com 7 ms para 100 mil, em geral não é.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 4.2 "Directed Graphs", topological sort ("Depth-first orders and topological sort"), pp. 575-584 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Seção 20.4 "Topological sort", pp. 573-576 — book
- [Princeton Algorithms, 4th Ed. — Topological.java (companion site)](https://algs4.cs.princeton.edu/42digraph/Topological.java.html) — doc
