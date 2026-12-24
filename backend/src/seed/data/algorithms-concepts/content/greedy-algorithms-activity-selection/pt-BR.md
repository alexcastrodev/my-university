---
version: 1.1
updatedAt: 2026-12-24
title: "Algoritmos Greedy: Seleção de Atividades e Por Que a Escolha Greedy Certa Importa"
description: "200 reuniões pedem uma sala. Por ordem de chegada, cabem 17. Escolhendo a que começa primeiro, 14. Escolhendo a que termina primeiro, 27, que é o máximo. Como saber se uma regra simples está certa."
---
## Objetivo

Há uma sala e 200 pedidos de reunião no mesmo dia. Quais aceitar, para ter o **maior número** de reuniões?

Há quatro regras que parecem razoáveis. A média de 300 dias aleatórios, no Java 25:

| Escolha primeiro | Reuniões na sala |
|---|---|
| A que começa primeiro | 13,8 |
| A que pediu primeiro | 17,2 |
| A mais curta | 26,4 |
| A que **termina** primeiro | **27,1** |

Só a última dá sempre o máximo. A mais curta quase chega lá, e isso é perigoso: ela parece certa nos testes.

Um algoritmo **guloso** faz a escolha que parece melhor agora, e nunca volta atrás. É simples e rápido. Mas só está certo quando se pode provar. Esta lição mostra como.

## Casos de Uso

- Agendar o uso de um recurso: uma sala, uma máquina, um estúdio.
- Ser a base do [Huffman](huffman-coding), do [Dijkstra](dijkstra-shortest-paths) e do [Kruskal](minimum-spanning-trees).
- Aproximações rápidas, quando a resposta exata é cara demais.

## Aprofundamento

### O código

```java
record Meeting(int start, int end) {}

static List<Meeting> mostMeetings(List<Meeting> requests) {
    var chosen = new ArrayList<Meeting>();
    int free = Integer.MIN_VALUE;                  // when the room becomes free
    for (Meeting m : requests.stream().sorted(Comparator.comparingInt(Meeting::end)).toList())
        if (m.start() >= free) { chosen.add(m); free = m.end(); }
    return chosen;
}
```

Ordenar é a parte mais cara. Para 1 milhão de pedidos, levou 255 ms.

### Veja acontecer

Os pedidos já estão em ordem da hora em que terminam:

```viz
type: moves
mark 0 | 9-10: a sala está livre. Escolha. Livre de novo às 10.
mark 1 | 10-11: a sala está livre. Escolha. Livre de novo às 11.
mark 2 | 9-12: a sala está ocupada até 11. Pule.
mark 3 | 11-13: a sala está livre. Escolha. Livre de novo às 13.
mark 4 | 12-14: a sala está ocupada até 13. Pule.
---
9-10
10-11
9-12
11-13
12-14
```

### Por que está certo

Pegue qualquer melhor resposta. Olhe a primeira reunião dela. Troque pela que termina primeiro de todas.

Ainda cabe? Sim: ela termina antes ou na mesma hora, então não atrapalha as próximas. E o número de reuniões é o mesmo. Então existe uma melhor resposta que **começa com a nossa escolha**. Para o resto do dia, repita o raciocínio.

Esse é o argumento da **troca**, o jeito mais comum de provar um algoritmo guloso: mostrar que trocar a escolha da melhor resposta pela sua não piora nada.

### Por que a mais curta está errada

| Reunião | Horário |
|---|---|
| A | 0 a 10 |
| B | 9 a 12 |
| C | 11 a 20 |

B é a mais curta, e atrapalha A e C. Escolhê-la primeiro dá 1 reunião. O melhor é 2.

Tente a troca aqui: troque A por B, e C não cabe mais. A prova falha, e mostra onde está o erro.

### Como testar uma regra

Antes de tentar provar, procure um contraexemplo. Escreva uma versão que tenta tudo, gere milhares de casos pequenos aleatórios, e compare. Leva alguns minutos, e acha quase toda regra errada.

Mas nenhuma quantidade de testes prova que está certo. Para isso, você precisa do argumento.

### Quando não funciona

Se cada reunião tem um **valor** (um aluguel, por exemplo), terminar primeiro não basta mais: uma reunião longa pode valer mais que três curtas. Aí é preciso [programação dinâmica](dynamic-programming-fundamentals). É igual com as [moedas](dynamic-programming-fundamentals) e com a [mochila](knapsack-01-vs-fractional).

## Trade-offs

- **Rápido e simples, ou errado**: sem uma prova, trate a resposta como uma aproximação, e diga isso no código.
- **Uma pequena mudança o quebra**: valores, duas salas ou intervalos entre reuniões são outros problemas.
- **O objetivo importa**: aqui é o número de reuniões. A regra não tenta manter a sala cheia.
- **Ninguém gostou do resultado?** As reuniões mais longas quase nunca ganham. O melhor para a conta pode não ser justo.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 15 "Greedy Algorithms", Seções 15.1 "An activity-selection problem" e 15.2 "Elements of the greedy strategy", pp. 415-430 — book
