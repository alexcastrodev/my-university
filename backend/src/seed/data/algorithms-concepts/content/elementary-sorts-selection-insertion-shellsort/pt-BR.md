---
version: 1.1
updatedAt: 2026-12-24
title: "Sorts Elementares: Seleção, Inserção e Shellsort"
description: "Em uma lista quase em ordem, a ordenação por inserção levou 0,07 ms, e o Arrays.sort, 1,13 ms. Com dados embaralhados, foi 280 vezes mais lenta. O que as ordenações simples ensinam, e por que as rápidas usam uma delas por dentro."
---
## Objetivo

100 mil números, em Java 25:

| | Embaralhados | Quase em ordem |
|---|---|---|
| Inserção | 1.111 ms | **0,07 ms** |
| Seleção | 1.323 ms | 1.285 ms |
| Shellsort | 8,2 ms | 0,64 ms |
| `Arrays.sort` | **3,9 ms** | 1,13 ms |

Na segunda coluna, 100 pares estavam fora do lugar, a 5 posições do certo. A inserção foi do penúltimo ao primeiro lugar, e ganhou da biblioteca por 16 vezes.

Não existe "algoritmo lento" sem dizer **com que dados**.

## Casos de Uso

- Entender como as rápidas funcionam por dentro: pedaços pequenos são ordenados por inserção.
- Manter uma lista pequena sempre em ordem enquanto chegam itens.
- Aprender a analisar código: são curtas e bem diferentes.

## Aprofundamento

### Inserção: Como Cartas na Mão

Pegue a próxima carta e empurre as maiores até achar o lugar dela.

```java
static void insertionSort(int[] a) {
    for (int i = 1; i < a.length; i++) {
        int value = a[i];
        int j = i - 1;
        while (j >= 0 && a[j] > value) {
            a[j + 1] = a[j];
            j--;
        }
        a[j + 1] = value;
    }
}
```

```viz
type: moves
mark 1 | Pegue o 2. Os da esquerda já estão em ordem.
swap 0 1 | 4 é maior: vai para a direita.
mark 2 | Pegue o 7. Os da esquerda já estão em ordem.
mark 3 | Pegue o 1. Os da esquerda já estão em ordem.
swap 2 3 | 7 é maior: vai para a direita.
swap 1 2 | 4 é maior: vai para a direita.
swap 0 1 | 2 é maior: vai para a direita.
mark 4 | Pegue o 5. Os da esquerda já estão em ordem.
swap 3 4 | 7 é maior: vai para a direita.
mark 5 | Pegue o 3. Os da esquerda já estão em ordem.
swap 4 5 | 7 é maior: vai para a direita.
swap 3 4 | 5 é maior: vai para a direita.
swap 2 3 | 4 é maior: vai para a direita.
---
4
2
7
1
5
3
```

Se o item já está no lugar, o laço de dentro não roda nem uma vez. É por isso que uma lista em ordem custa `n`, e uma invertida custa `n²`. Mais precisamente: o custo é o número de **inversões**, pares fora de ordem.

### Seleção: Ache o Menor

Ache o menor de todos, ponha em primeiro. Ache o menor do resto, ponha em segundo. Ela sempre percorre tudo o que falta, e não percebe que a lista já estava em ordem: 1.285 ms contra 1.323 ms.

Tem uma virtude: no máximo `n` trocas. Serve quando gravar é muito caro, o que hoje é raro.

### Bubble Sort

Compara vizinhos e troca, muitas vezes. Perde da inserção em praticamente tudo. É famoso por ser fácil de explicar, e não por ser útil.

### Shellsort: Pular Antes

A fraqueza da inserção é andar **uma posição por vez**. O Shellsort ordena primeiro itens distantes (de 1.000 em 1.000, por exemplo), depois mais próximos, e termina com uma inserção normal, com a lista quase em ordem.

Os primeiros passos usam saltos grandes, e o último recebe o melhor caso. Foi 135 vezes mais rápido que a inserção, com algumas linhas a mais, sem recursão e sem um segundo array. É usado em aparelhos pequenos.

### Onde a Inserção Ganha

Tempo para ordenar **um** array pequeno:

| Itens | Inserção | Mergesort | `Arrays.sort` |
|---|---|---|---|
| 8 | **48 ns** | 94 ns | 92 ns |
| 32 | **253 ns** | 574 ns | 290 ns |
| 128 | **1.443 ns** | 3.157 ns | 1.837 ns |

Ela não chama funções, não cria arrays e anda por memória vizinha. As ordenações reais dividem com um algoritmo sofisticado e, quando o pedaço tem algumas dezenas, terminam com inserção.

## Trade-offs

- **Inserção**: ótima com poucos itens ou quase em ordem, estável, e péssima com muitos embaralhados.
- **Seleção**: poucas trocas, e sempre lenta.
- **Shellsort**: simples e razoável, e não é estável.
- **No trabalho, use `List.sort`.** Se a lista está sempre quase em ordem, ele já aproveita isso: veja [mergesort](mergesort).

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 2.1 "Elementary Sorts", pp. 244-265 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 2.1 "Insertion sort", pp. 17-24 — book
- [Princeton Algorithms, 4th Ed. — Elementary Sorts (companion site)](https://algs4.cs.princeton.edu/21elementary/) — doc
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
