---
version: 1.1
updatedAt: 2026-12-24
title: "Quicksort: Particionamento e Escolha do Pivô"
description: "Com o primeiro item como pivô, uma lista já em ordem precisou de 50 milhões de comparações, e uma aleatória, 164 mil. Como dividir, por que sortear o pivô, e por que valores repetidos precisam de três partes."
---
## Objetivo

Um quicksort que escolhe sempre o **primeiro** item como pivô, com 10 mil números:

| Os números estavam | Comparações |
|---|---|
| Embaralhados | 164.482 |
| **Já em ordem** | **49.995.000** |

A entrada mais fácil é a pior. Com 200 mil em ordem, o programa terminou com `StackOverflowError`. E uma lista já em ordem é a mais comum na vida real.

O quicksort escolhe um item (o **pivô**), põe os menores antes e os maiores depois, e repete em cada lado. Bem feito, está entre os mais rápidos que existem.

## Casos de Uso

- Ordenar números na memória: o `Arrays.sort` de `int[]` usa um quicksort com dois pivôs.
- Achar os 10 maiores sem ordenar tudo: o [quickselect](quickselect-and-order-statistics) usa a mesma divisão.
- Entrevistas: escrever a divisão sem erros.

## Aprofundamento

### A Divisão em Três Partes

```java
static void quicksort(int[] a, int lo, int hi) {
    if (lo >= hi) return;
    int pivot = a[ThreadLocalRandom.current().nextInt(lo, hi + 1)];
    int less = lo, i = lo, greater = hi;
    while (i <= greater) {
        if (a[i] < pivot) swap(a, less++, i++);
        else if (a[i] > pivot) swap(a, i, greater--);
        else i++;
    }
    quicksort(a, lo, less - 1);
    quicksort(a, greater + 1, hi);
}

static void swap(int[] a, int i, int j) {
    int t = a[i];
    a[i] = a[j];
    a[j] = t;
}
```

Veja uma divisão, com o pivô 5:

```viz
type: moves
mark 0 | O pivô é 5. Os menores vão para o começo, os maiores para o fim.
mark 0 | Igual ao pivô: fica no meio.
swap 0 1 | 2 é menor que 5: vai para o começo.
swap 2 6 | 8 é maior que 5: vai para o fim. Confira o que veio.
swap 1 2 | 3 é menor que 5: vai para o começo.
mark 3 | Igual ao pivô: fica no meio.
swap 2 4 | 1 é menor que 5: vai para o começo.
mark 5 | 9 é maior, e já está no fim.
mark 3 | Todo 5 está no lugar final. Agora repita em cada lado.
---
5
2
8
5
1
9
3
```

Quando um item vai para o fim, `i` **não avança**: o que veio de lá ainda não foi examinado. Esse é o erro mais comum.

### Por Que Sortear o Pivô

Com um bom pivô, cada lado fica com perto da metade, e há cerca de `log n` níveis. Com o menor de todos, um lado fica vazio e o outro com tudo: `n` níveis, e O(n²).

| Escolha | Perigo |
|---|---|
| Primeiro ou último | dados já em ordem |
| Meio | quem conhece o código pode criar uma lista ruim |
| **Sorteado** | nenhum na prática |

Com o sorteio, nenhuma entrada é ruim. Só a sorte poderia ser, e com listas grandes a chance é ridícula.

### Por Que Três Partes

100 mil números, mas com só três valores diferentes (como o status de um pedido):

| Divisão | |
|---|---|
| Em duas (`<` e o resto) | **1,67 bilhão** de comparações |
| Em três (`<`, `=`, `>`) | ordenado em 0,4 ms |

Em duas partes, todos os iguais ao pivô caem no mesmo lado, e a divisão quase não divide. Em três, eles ficam prontos de uma vez.

### Comparado

Números aleatórios, em Java 25:

| | 100 mil | 5 milhões |
|---|---|---|
| Quicksort (este, com inserção para pedaços menores que 20) | 4,6 ms | 314 ms |
| Mergesort | 6,2 ms | 419 ms |
| `Arrays.sort` | 3,9 ms | 260 ms |

Ele ganha do mergesort, com o mesmo O(n log n), porque não copia para outro array e percorre a memória em ordem.

## Trade-offs

- **Sem um segundo array**, só a pilha das chamadas.
- **Não é estável**: dois pedidos com a mesma data podem trocar de ordem entre si. É por isso que o Java usa outro algoritmo para objetos, o [mergesort](mergesort).
- **O pior caso existe.** Se alguém pode escolher os dados e o pivô é previsível, é um jeito de atacar. Bibliotecas reais mudam para heapsort quando a profundidade cresce demais.
- **No trabalho, chame `Arrays.sort`.** Escreva um para entender a divisão, que aparece em muitos outros problemas.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 2.3 "Quicksort", pp. 288-307 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 7 "Quicksort", pp. 182-204 — book
- [Princeton Algorithms, 4th Ed. — Quicksort (companion site)](https://algs4.cs.princeton.edu/23quicksort/) — doc
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
