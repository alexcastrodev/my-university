---
version: 1.1
updatedAt: 2026-12-24
title: "Fluxo Máximo e Corte Mínimo: Caminhos de Aumento e Ford-Fulkerson"
description: "Ao dar 200 tarefas a 200 pessoas, pegando a primeira livre, 163 ficaram com uma. Com fluxo máximo, 185. Quanto passa por uma rede, por que é preciso poder devolver, e onde está o gargalo."
---
## Objetivo

São 200 pessoas e 200 tarefas. Cada pessoa sabe fazer cerca de 3. Quantas conseguem uma tarefa?

| Como | Pessoas com tarefa |
|---|---|
| Cada uma pega a primeira livre | 163 |
| Fluxo máximo | **185** |

185 é o **máximo**: nenhum outro jeito de distribuir faz melhor.

O **fluxo máximo** pergunta quanto consegue passar por uma rede, de uma origem até um destino, quando cada cano tem um limite. Muitos problemas que não parecem água são resolvidos por ele. Esta lição mostra como funciona, e como achar o gargalo.

## Casos de Uso

- Distribuir pessoas entre tarefas, ou requisições entre servidores.
- Quanto tráfego uma rede aguenta, e qual ligação ampliar.
- Separar uma imagem em objeto e fundo.

## Aprofundamento

### Empurre enquanto houver caminho

1. Ache um caminho da origem ao destino em que todo cano ainda tenha espaço.
2. Empurre o quanto o cano mais apertado permitir.
3. Repita até não haver caminho.

Esse é o método de Ford e Fulkerson. Mas falta uma coisa.

### É preciso poder devolver

Ana sabe fazer as tarefas 1 e 2. Beto só sabe a tarefa 1. Se Ana pega a tarefa 1 primeiro, Beto fica sem nenhuma.

A solução: ao empurrar por um cano, abra o mesmo tanto de espaço no **sentido contrário**. Passar por ali quer dizer "desfazer uma parte do que decidi". O caminho para Beto fica: Beto pega a tarefa 1, Ana a devolve, e pega a tarefa 2.

```mermaid
graph LR
  S["Origem"] --> A["Ana"]
  S --> B["Beto"]
  A -->|"devolve"| T1["Tarefa 1"]
  A -->|"pega"| T2["Tarefa 2"]
  B -->|"pega"| T1
  T1 --> F["Destino"]
  T2 --> F
```

Foi esse detalhe que levou o resultado de 163 para 185.

### O código

```java
static long maxFlow(long[][] room, int source, int sink) {   // room: capacity left. It changes
    int n = room.length;
    long total = 0;
    while (true) {
        int[] from = new int[n];
        Arrays.fill(from, -1);
        from[source] = source;
        var queue = new ArrayDeque<Integer>(List.of(source));
        while (!queue.isEmpty() && from[sink] == -1) {        // the path with the fewest steps
            int now = queue.remove();
            for (int next = 0; next < n; next++)
                if (from[next] == -1 && room[now][next] > 0) { from[next] = now; queue.add(next); }
        }
        if (from[sink] == -1) return total;                   // no path left

        long amount = Long.MAX_VALUE;
        for (int v = sink; v != source; v = from[v]) amount = Math.min(amount, room[from[v]][v]);
        for (int v = sink; v != source; v = from[v]) {
            room[from[v]][v] -= amount;
            room[v][from[v]] += amount;                       // allows giving back later
        }
        total += amount;
    }
}
```

Para distribuir tarefas: um cano de 1 da origem para cada pessoa, de 1 de cada pessoa para cada tarefa que ela sabe, e de 1 de cada tarefa para o destino.

### Escolha o caminho mais curto

O método não diz **qual** caminho escolher, e isso importa. Em uma rede famosa com 4 lugares, canos de capacidade C, e um de capacidade 1 no meio:

| C | Rodadas, escolhendo mal | Rodadas, sempre o caminho mais curto |
|---|---|---|
| 1.000 | 2.000 | 2 |
| 1.000.000 | **2.000.000** | 2 |

Escolhendo mal, cada rodada passa pelo cano do meio e empurra só 1. Com a [BFS](breadth-first-search), que acha o caminho com menos passos, isso não acontece. Essa versão se chama Edmonds-Karp, e o limite dela depende só do tamanho da rede.

### O gargalo

Quando não há mais caminhos, veja quais lugares a origem ainda alcança. Os canos cheios que saem desse grupo são o **corte mínimo**: o conjunto mais barato de canos que, se tirados, separa a origem do destino.

O fluxo máximo é sempre **igual** ao corte mínimo. Isso tem um uso prático: para aumentar o fluxo, amplie um desses canos. Ampliar qualquer outro não faz nada.

## Trade-offs

- **A tabela de n por n**: é simples, mas com muitos lugares e poucos canos ela desperdiça memória e tempo. Use listas.
- **Versões mais rápidas**: para redes grandes, procure Dinic ou push-relabel em uma biblioteca pronta.
- **Ele maximiza a quantidade, e não a qualidade**: se cada par tem um custo, veja a [atribuição](bipartite-matching-and-assignment-problem).
- **Mais de uma resposta**: o valor máximo é um só, mas pode haver vários jeitos de chegar a ele.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — "Network-Flow Algorithms" (Ford-Fulkerson algorithm, residual networks, maxflow-mincut theorem), pp. 888-899 — doc
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 24 "Maximum Flow," Section 24.2 "The Ford-Fulkerson method," pp. 676-696 — doc
- [Princeton Algorithms, 4th Ed. — Maximum Flow (companion site)](https://algs4.cs.princeton.edu/64maxflow/) — doc
