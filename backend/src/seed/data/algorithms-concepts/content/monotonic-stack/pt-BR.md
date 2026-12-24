---
version: 1.1
updatedAt: 2026-12-24
title: "Monotonic Stack: Maior/Menor Elemento Próximo em O(n)"
description: "Em quantos dias vai esquentar? Para 200 mil dias cada vez mais frios, dois laços levaram 2,5 segundos, e uma pilha, 0,16 ms. Como guardar só quem ainda está esperando, e a mesma ideia para o maior retângulo."
---
## Objetivo

Para cada dia, quantos dias faltam até um **mais quente**? Com 200 mil dias, no Java 25:

| Temperaturas | Olhando para a frente a partir de cada dia | Pilha |
|---|---|---|
| Aleatórias | 57 ms | 1,3 ms |
| Sempre esfriando | **2.480 ms** | **0,16 ms** |

Com as aleatórias, um dia mais quente aparece logo, e dois laços não são tão ruins. Quando só esfria, cada dia olha até o fim e não acha nada.

A pilha olha a pergunta pelo outro lado: em vez de cada dia procurar o próximo, **cada dia novo responde para quem estava esperando**.

Esta lição mostra como funciona, e como usar a mesma ideia em um problema mais difícil.

## Casos de Uso

- O próximo item maior ou o próximo menor, para cada item de uma lista.
- Para cada dia, por quantos dias seguidos o preço foi menor.
- O maior retângulo dentro de um gráfico de barras.

## Aprofundamento

### Quem ainda está esperando

Percorra os dias. A pilha guarda os dias que ainda não acharam um mais quente. Quando chega um dia novo:

1. Enquanto o dia do topo for mais frio que hoje, ele achou a resposta. Tire-o.
2. Hoje entra na pilha, para esperar.

Com 23, 24, 25, 21, 19, 22, 26, 23:

| Dia | Temperatura | Quem recebe resposta | Quem continua esperando |
|---|---|---|---|
| 0 | 23 | | 23 |
| 1 | 24 | dia 0: 1 dia | 24 |
| 2 | 25 | dia 1: 1 dia | 25 |
| 3 | 21 | | 25, 21 |
| 4 | 19 | | 25, 21, 19 |
| 5 | 22 | dia 4: 1 dia, dia 3: 2 dias | 25, 22 |
| 6 | 26 | dia 5: 1 dia, dia 2: 4 dias | 26 |
| 7 | 23 | | 26, 23 |

Olhe a última coluna: ela sempre vai do mais quente para o mais frio. É isso que quer dizer **monotônica**. E por isso basta conferir o topo: se hoje não é mais quente que o topo, não é mais quente que ninguém abaixo.

### O código

```java
static int[] daysUntilWarmer(int[] temperature) {
    int n = temperature.length, top = 0;
    int[] answer = new int[n];
    int[] waiting = new int[n];   // a stack of days that did not find a warmer one
    for (int day = 0; day < n; day++) {
        while (top > 0 && temperature[waiting[top - 1]] < temperature[day]) {
            int before = waiting[--top];
            answer[before] = day - before;
        }
        waiting[top++] = day;
    }
    return answer;   // 0 for whoever is still waiting
}
```

A pilha guarda o **dia**, e não a temperatura. Com o dia, você acha a temperatura, e também calcula a distância.

### Por que é linear

Há um `while` dentro do `for`, mas cada dia entra na pilha uma vez e sai no máximo uma vez. No total, são no máximo 2n operações. É o raciocínio da [análise amortizada](amortized-analysis).

### Maior retângulo

Barras lado a lado, cada uma com uma altura. Qual é o maior retângulo que cabe dentro delas? Com `[2, 1, 5, 6, 2, 3]`, é 10: altura 5, sobre as barras 5 e 6.

Para cada barra, pergunte: até onde vai um retângulo com a **minha** altura? Até a primeira barra mais baixa de cada lado. Agora as barras que esperam são as que ainda podem crescer, da mais baixa para a mais alta:

```java
static long largestRectangle(int[] height) {
    int n = height.length, top = 0;
    int[] stack = new int[n];
    long best = 0;
    for (int i = 0; i <= n; i++) {
        int now = i == n ? 0 : height[i];   // a 0 at the end empties the stack
        while (top > 0 && height[stack[top - 1]] >= now) {
            long h = height[stack[--top]];
            int left = top == 0 ? 0 : stack[top - 1] + 1;
            best = Math.max(best, h * (i - left));
        }
        if (i < n) stack[top++] = i;
    }
    return best;
}
```

Quando chega uma barra mais baixa, a do topo não pode continuar. O limite direito dela é a barra que chegou. O limite esquerdo é a que está abaixo dela na pilha.

Com 200 mil barras aleatórias, testar todos os trechos levou **10 segundos**, e a pilha, 1,3 ms.

### Valores iguais

Decida o que fazer com empates. Em "mais quente", um dia igual não conta, então o código usa `<`. Se bastasse "igual ou mais quente", seria `<=`. Isso não causa um erro: só dá outra resposta. Teste com valores repetidos.

## Trade-offs

- **Ela resolve "o próximo que..."**: para o maior valor de um trecho qualquer, é preciso outra estrutura.
- **Uma direção por vez**: para o anterior, em vez do próximo, olhe quem fica no topo quando o item entra.
- **Um array como pilha**: aqui ele evita criar objetos, como faria um `ArrayDeque<Integer>`. Em código comum, o `ArrayDeque` é mais claro.
- **Janela que anda**: para o maior entre os últimos k, use a mesma ideia com uma fila de duas pontas. Veja [janela deslizante](sliding-window).

## Documentation Links

- Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Capítulo 16 "Amortized Analysis," Seção 16.1 (o exemplo da pilha com MULTIPOP do qual o limite O(n) desta técnica é uma aplicação direta) — book
- Robert Sedgewick, Kevin Wayne — Algorithms, 4th Edition (Addison-Wesley, 2011) — Seção 1.3, "Bags, Queues, and Stacks" — book
