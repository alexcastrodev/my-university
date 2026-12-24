---
version: 1.1
updatedAt: 2026-12-24
title: "Programação Dinâmica: Memoização, Tabulação e Corte de Hastes"
description: "Para dar 40 em moedas, uma recursão simples fez 18,5 milhões de chamadas. Uma tabela de 40 posições fez 160 passos. Como perceber que você resolve o mesmo problema de novo, e como guardar as respostas."
---
## Objetivo

Você tem moedas de 1, 4, 5 e 10. Qual é o menor número de moedas que dá um certo valor?

Uma recursão simples tenta cada moeda, e resolve o resto. Medido no Java 25:

| Valor | Chamadas da recursão | Passos com uma tabela |
|---|---|---|
| 20 | 4.947 | 80 |
| 30 | 302.782 | 120 |
| 40 | **18.512.527** | **160** |

Cada 10 a mais multiplicam as chamadas por 60. O motivo: ela resolve os **mesmos** valores milhares de vezes. **Programação dinâmica** é resolver cada um só uma vez, e guardar a resposta.

Esta lição mostra como reconhecer esses problemas, e como montar a tabela.

## Casos de Uso

- Comparar textos, como faz o `diff`: [maior subsequência comum](longest-common-subsequence).
- Sugerir correções para uma palavra: [distância de edição](edit-distance-levenshtein).
- Escolher o que cabe em um limite: [mochila](knapsack-01-vs-fractional).

## Aprofundamento

### A recursão que repete

```java
static int slow(int[] coins, int amount) {
    if (amount == 0) return 0;
    int best = Integer.MAX_VALUE;                  // impossible
    for (int coin : coins)
        if (coin <= amount) {
            int rest = slow(coins, amount - coin);
            if (rest != Integer.MAX_VALUE) best = Math.min(best, rest + 1);
        }
    return best;
}
```

Para dar 40, ela pede 39, 36, 35 e 30. Para dar 39, ela pede de novo o 35. E o 35 é calculado do zero a cada vez.

Só existem 40 valores diferentes. São 18 milhões de chamadas para 40 perguntas diferentes.

### A tabela

Resolva do menor para o maior. Quando você chega ao 40, as respostas de que ele precisa estão prontas:

```java
static int fewestCoins(int[] coins, int amount) {
    int[] best = new int[amount + 1];              // best[v]: fewest coins that add up to v
    for (int v = 1; v <= amount; v++) {
        best[v] = Integer.MAX_VALUE;
        for (int coin : coins)
            if (coin <= v && best[v - coin] != Integer.MAX_VALUE)
                best[v] = Math.min(best[v], best[v - coin] + 1);
    }
    return best[amount];                           // MAX_VALUE: impossible
}
```

Para 1 milhão, levou 11 ms.

Há também um meio-termo: mantenha a recursão, e guarde cada resposta em um mapa antes de devolvê-la. Isso se chama **memoização**. É fácil de acrescentar a um código que já existe, mas uma recursão muito funda pode derrubar a pilha.

### Por que não pegar a maior moeda?

É o que fazemos no supermercado. Mas para 8, pegar a maior primeiro dá 5 + 1 + 1 + 1, 4 moedas. O melhor é 4 + 4, só **2**.

Com essas moedas, pegar sempre a maior foi pior em 19 dos primeiros 100 valores. Essa estratégia se chama [gulosa](greedy-algorithms-activity-selection), e ela precisa de uma prova.

### Quais moedas?

A tabela diz quantas. Para saber quais, guarde em cada passo a escolha que ganhou, e ande para trás:

```java
static List<Integer> whichCoins(int[] coins, int amount) {
    int[] best = new int[amount + 1], last = new int[amount + 1];
    for (int v = 1; v <= amount; v++) {
        best[v] = Integer.MAX_VALUE;
        for (int coin : coins)
            if (coin <= v && best[v - coin] != Integer.MAX_VALUE && best[v - coin] + 1 < best[v]) {
                best[v] = best[v - coin] + 1;
                last[v] = coin;                    // the choice that won
            }
    }
    if (best[amount] == Integer.MAX_VALUE) return List.of();
    var used = new ArrayList<Integer>();
    for (int v = amount; v > 0; v -= last[v]) used.add(last[v]);
    return used;
}
```

Isso funciona para quase todo problema com tabela.

### Como reconhecer

Dois sinais, juntos:

1. **A melhor resposta é feita de melhores respostas de problemas menores.** Se o melhor jeito de dar 40 termina com um 5, o resto é o melhor jeito de dar 35.
2. **Os problemas menores se repetem.** Se não se repetem, guardar não ganha nada. No [merge sort](mergesort), cada metade é diferente, e uma tabela não ajuda.

### A receita

1. Diga em uma frase o que cada posição guarda. Aqui: "o menor número de moedas que soma `v`".
2. Escreva como obtê-la a partir das menores.
3. Preencha os menores casos.
4. Escolha uma ordem em que as menores venham antes.

Quase toda a dificuldade está no passo 1. Se a frase é confusa, o código também será.

## Trade-offs

- **Memória em troca de tempo**: muitas vezes só a última linha da tabela é necessária.
- **A tabela pode ser grande demais**: se o valor é 10 bilhões, são 10 bilhões de posições.
- **Tabela ou memoização**: a tabela é mais rápida e segura para a pilha. A memoização calcula só o necessário.
- **Teste com uma versão lenta**: escreva a recursão simples, e compare as duas com casos pequenos aleatórios. Foi assim que o código desta lição foi conferido.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 14 "Dynamic Programming" (abertura) e Seção 14.1 "Rod cutting", pp. 361-372 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Seção 14.3 "Elements of dynamic programming", pp. 382-390 — book
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
