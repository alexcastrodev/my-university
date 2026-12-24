---
version: 1.1
updatedAt: 2026-12-24
title: "Mochila 0-1 vs. Fracionária: Por Que a Mesma Estrutura Precisa de Técnicas Diferentes"
description: "Escolher o que vale mais por quilo errou a melhor resposta em 47% de 10.000 testes. Se os itens podem ser cortados, a mesma regra é perfeita. E um laço na direção errada leva o mesmo item cinco vezes."
---
## Objetivo

Uma mochila aguenta 50 kg. Quais itens levar, para ter o maior valor?

| Item | Peso | Valor | Valor por quilo |
|---|---|---|---|
| A | 10 | 60 | 6 |
| B | 20 | 100 | 5 |
| C | 30 | 120 | 4 |

A regra natural é pegar o que vale mais por quilo: A, depois B. Dá **160**. Mas B e C dão **220**.

Em 10.000 testes aleatórios no Java 25, essa regra errou a melhor resposta em **47%**. Mesmo assim, se você pudesse cortar os itens, como com ouro em pó, ela estaria sempre certa.

Esta lição mostra por que uma diferença pequena no problema muda o algoritmo.

## Casos de Uso

- Escolher projetos com um orçamento limitado.
- Decidir o que manter em um cache com limite de memória.
- Escolher quais tarefas cabem no tempo disponível.

## Aprofundamento

### Se você pode cortar

Leve A inteiro, B inteiro, e 20 kg de C: 60 + 100 + 80 = **240**. A mochila está cheia, e cada quilo leva a coisa mais valiosa possível. Não há como melhorar.

Essa é a versão **fracionária**. A regra [gulosa](greedy-algorithms-activity-selection) funciona: ordene por valor por quilo, e pegue até encher.

### Se você não pode cortar

Depois de A e B sobram 20 kg livres, e C não cabe. Um item que vale menos por quilo pode encaixar melhor no espaço.

Nos testes aleatórios, o pior caso da regra conseguiu 84% do melhor valor. Mas dá para montar um muito pior. Com capacidade 100, um item de 1 kg que vale 2, e um de 100 kg que vale 100: a regra pega o pequeno, e consegue **2** em vez de **100**.

### A tabela

Para cada item, há duas possibilidades: não levar, ou levar e usar o que sobra do melhor jeito. É [programação dinâmica](dynamic-programming-fundamentals):

```java
static long knapsack(int[] weight, int[] value, int capacity) {
    long[] best = new long[capacity + 1];          // best[c]: highest value that fits in c
    for (int i = 0; i < weight.length; i++)
        for (int c = capacity; c >= weight[i]; c--)    // from the end to the start
            best[c] = Math.max(best[c], best[c - weight[i]] + value[i]);
    return best[capacity];
}
```

### A direção do laço

O laço da capacidade vai do **fim para o começo**. Se você inverter, o exemplo acima dá **300**: o item A cinco vezes.

O motivo: `best[c - weight[i]]` deveria ser a resposta **sem** este item. Do começo para o fim, essa posição já foi mudada, e pode já incluí-lo.

Nem sempre é um erro. Se você pode repetir itens, como com moedas, a direção do começo para o fim é a certa.

### O tempo depende do número, e não da quantidade

Com 100 itens:

| Capacidade | Tempo |
|---|---|
| 10 mil | 0,6 ms |
| 1 milhão | 58 ms |
| 100 milhões | **6,1 s** |

O número de itens não mudou. Medir em gramas em vez de quilos deixa 1.000 vezes mais lento. Só é um bom algoritmo se a capacidade é um número pequeno.

Tentar todas as combinações é pior: com 25 itens, levou 1,3 s, e cada item a mais dobra isso. Não se conhece um algoritmo que seja rápido em todos os casos. Veja [P e NP](p-vs-np-and-reducibility).

## Trade-offs

- **Quase o melhor basta?** Use a regra gulosa, compare com o item mais valioso sozinho, e fique com o maior. Nunca dá menos que metade do melhor.
- **Pesos grandes**: arredonde. Você perde um pouco de precisão, e ganha muito tempo.
- **Pesos decimais**: transforme em números inteiros antes.
- **Quais itens?** O código dá só o valor. Para saber quais, guarde as escolhas, como nas moedas.
- **Restrições reais**: "se levar A, precisa levar B" já não é este problema. Use uma biblioteca de otimização.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4th Edition (MIT Press, 2022) — Chapter 15 "Greedy Algorithms", Section 15.2 "Elements of the greedy strategy" (knapsack problem setup, optimal-substructure argument for both variants, and Figure 15.3's counterexample), pp. 428-431 — book
- [Comparator — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Comparator.html) — doc
