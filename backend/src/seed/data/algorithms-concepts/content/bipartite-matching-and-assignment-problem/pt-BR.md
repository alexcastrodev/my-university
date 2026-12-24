---
version: 1.1
updatedAt: 2026-12-24
title: "Maximum Bipartite Matching e o Algoritmo Húngaro"
description: "Com 100 pessoas e 100 tarefas, dar a cada uma a primeira tarefa livre atendeu 82. Deixando as pessoas trocarem, 94. E em um problema com custos, decidir em fila custou o dobro do melhor."
---
## Objetivo

São 100 pessoas e 100 tarefas. Cada pessoa sabe fazer até 3 delas, e cada tarefa precisa de uma só pessoa. Quantas tarefas podem ser feitas?

Comparei dois jeitos no Java 25. A média de 200 casos aleatórios:

| Como | Tarefas feitas |
|---|---|
| Cada pessoa pega a primeira tarefa livre | 82,4 |
| Permitindo **trocas** | **94,1** |

O segundo é sempre o melhor possível. A diferença toda está em uma pergunta: "você pode mudar para outra tarefa, para eu ficar com a sua?"

Esta lição mostra esse algoritmo, chamado **bipartite matching**, e o que muda quando cada escolha tem um custo.

## Casos de Uso

- Pessoas e turnos, motoristas e corridas, salas e turmas.
- Distribuir tarefas a servidores que as suportam.
- Ligar objetos entre dois quadros de um vídeo.

## Aprofundamento

### Por que a primeira livre não basta

- Ana sabe fazer **pão** ou **bolo**.
- Bruno só sabe fazer **pão**.

Ana chega primeiro e pega o pão. Bruno fica sem nada. Mas, se Ana mudar para o bolo, os dois têm uma tarefa.

```mermaid
graph LR
  A["Ana"] ---|"muda para este"| C["bolo"]
  A -.-|"deixa"| P["pão"]
  B["Bruno"] ---|"agora pode entrar"| P
```

### Pedindo para trocar

Para cada pessoa, olhe as tarefas que ela sabe fazer. Se uma está livre, pegue. Se tem dono, pergunte se o dono pode mudar para outra. O dono faz o mesmo, e assim por diante.

```java
static int[] match(List<List<Integer>> canDo, int tasks) {   // canDo.get(p): the tasks of person p
    int[] doneBy = new int[tasks];                           // who has each task
    Arrays.fill(doneBy, -1);
    for (int p = 0; p < canDo.size(); p++) place(p, canDo, doneBy, new boolean[tasks]);
    return doneBy;
}

static boolean place(int person, List<List<Integer>> canDo, int[] doneBy, boolean[] asked) {
    for (int task : canDo.get(person)) {
        if (asked[task]) continue;
        asked[task] = true;
        if (doneBy[task] == -1 || place(doneBy[task], canDo, doneBy, asked)) {   // free, or the owner can change
            doneBy[task] = person;
            return true;
        }
    }
    return false;
}
```

O array `asked` evita perguntar pela mesma tarefa duas vezes na mesma busca. Sem ele, duas pessoas poderiam perguntar uma à outra para sempre.

Quando mais ninguém consegue entrar fazendo trocas, está provado que o resultado é o máximo.

### Quanto tempo leva

Com até 3 tarefas por pessoa, colocar 1.000 pessoas levou 3 ms, e 10.000 levou 311 ms. Para casos muito maiores, o algoritmo de **Hopcroft-Karp** acha muitas trocas de uma vez.

Este também é um problema de [fluxo máximo](max-flow-min-cut-ford-fulkerson), com capacidade 1 em cada ligação.

### Quando cada escolha tem um custo

Agora todos sabem fazer tudo, mas cada um leva um tempo diferente:

| | Tarefa 1 | Tarefa 2 | Tarefa 3 |
|---|---|---|---|
| Ana | 9 | **2** | 7 |
| Bruno | **6** | 4 | 3 |
| Carla | 5 | 8 | **1** |

Se cada um, em ordem, pega a mais rápida que está livre, o total é 2 + 3 + 5 = **10**. O melhor é 2 + 6 + 1 = **9**: Bruno abre mão da sua mais rápida, porque ela vale mais para Carla.

Com 50 pessoas e custos aleatórios de 1 a 100, a diferença é grande (média de 200 casos):

| Como | Custo total |
|---|---|
| Em fila, cada um pega a mais barata | 377,9 |
| O melhor | **183,5** |

### O algoritmo húngaro

A ideia: subtrair o mesmo valor de uma linha inteira não muda quem é a melhor escolha. Só muda o total.

1. Subtraia de cada linha o seu menor valor. Faça o mesmo com cada coluna.
2. Agora há zeros. Se dá para escolher um zero por linha e por coluna, **é o melhor**: nenhum total pode ser menor que zero.
3. Se não dá, ajuste os valores para criar novos zeros, e tente de novo.

No exemplo acima, os passos 1 e 2 já bastam.

Com 10 pessoas, testar tudo levou 47 ms, e este algoritmo, menos de 0,001 ms. Com 1.000 pessoas, ele levou 33 ms.

## Trade-offs

- **Não escreva o húngaro à mão**: é fácil errar. Em Python, use `scipy.optimize.linear_sum_assignment`. Em Java, OR-Tools ou JGraphT.
- **Mais pessoas que tarefas**: complete com tarefas imaginárias de custo 0.
- **Mais regras**: se uma pessoa pode fazer duas tarefas, use fluxo. Se são trios, já é um dos [problemas difíceis](p-vs-np-and-reducibility).
- **O melhor total pode ser injusto**: uma pessoa pode ficar com todas as opções ruins. Se isso importa, ponha no custo.
- **Pessoas que chegam com o tempo**: você decide [sem conhecer o futuro](online-algorithms-caching-and-competitive-ratio). Esperar alguns segundos e decidir para um grupo costuma dar resultados melhores.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 25.1 "Maximum bipartite matching (revisited)" and Section 25.3 "The Hungarian algorithm for the assignment problem", pp. 705-716, 723-739](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
