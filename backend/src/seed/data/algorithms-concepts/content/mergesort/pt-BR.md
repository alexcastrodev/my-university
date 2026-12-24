---
version: 1.1
updatedAt: 2026-12-24
title: "Mergesort: O(n log n) Garantido via Divisão e Fusão"
description: "Ordenar 1 milhão de objetos levou 18,6 milhões de comparações. Com a lista já em ordem, 999.999. Como juntar duas metades ordenadas, por que isso nunca tem um caso ruim, e por que o Java usa a ideia para objetos."
---
## Objetivo

Juntar duas listas **já ordenadas** é fácil: olhe o primeiro de cada uma, pegue o menor, repita. O mergesort só faz isso. Ele divide até pedaços de um item, que estão sempre ordenados, e os junta de volta.

Não há caso ruim. Sejam quais forem os dados, ele divide pela metade, e há `log n` níveis com `n` de trabalho: sempre O(n log n).

O Java usa uma versão dele, o *TimSort*, para ordenar objetos. Contei as comparações com 1 milhão:

| A lista estava | Comparações |
|---|---|
| Embaralhada | 18.640.617 |
| Já em ordem | **999.999** |
| Em ordem, com 1.000 novos no fim | 1.027.972 |

## Casos de Uso

- `List.sort`, `Collections.sort` e `Arrays.sort` de objetos.
- Dados que não cabem na memória: ordene pedaços, salve, e junte os arquivos.
- Juntar resultados já ordenados que vieram de vários servidores.
- Bancos de dados: juntar duas tabelas ordenadas (*merge join*).

## Aprofundamento

### Dividir e Juntar

```mermaid
flowchart TB
    A["5 2 8 1"] --> B["5 2"]
    A --> C["8 1"]
    B --> D["5"]
    B --> E["2"]
    C --> F["8"]
    C --> G["1"]
    D --> H["2 5"]
    E --> H
    F --> I["1 8"]
    G --> I
    H --> J["1 2 5 8"]
    I --> J
```

```java
static void mergeSort(int[] a, int[] copy, int from, int to) {
    if (to - from < 2) return;
    int mid = (from + to) >>> 1;
    mergeSort(a, copy, from, mid);
    mergeSort(a, copy, mid, to);

    System.arraycopy(a, from, copy, from, to - from);
    int left = from, right = mid;
    for (int k = from; k < to; k++) {
        boolean takeLeft = right == to || (left < mid && copy[left] <= copy[right]);
        a[k] = takeLeft ? copy[left++] : copy[right++];
    }
}
```

Chame com `mergeSort(a, new int[a.length], 0, a.length)`. O segundo array é criado **uma vez**, e não em cada chamada.

### A Junção, Passo a Passo

Juntar `2 5` com `1 8`:

| Esquerda | Direita | Pega |
|---|---|---|
| **2** 5 | **1** 8 | 1 |
| **2** 5 | **8** | 2 |
| **5** | **8** | 5 |
| | **8** | 8, sem comparar |

Quatro itens, três comparações. Juntar `n` itens custa menos de `n` comparações.

### Iguais Mantêm a Ordem

Veja o `<=` no código: no empate, ele pega da **esquerda**, que veio antes. A ordenação é, portanto, **estável**. Se você ordena os pedidos por data e depois por cliente, os pedidos de cada cliente continuam por data.

Com `<`, ainda ordenaria, e essa garantia sumiria sem erro nenhum. No Java, a garantia está na documentação de `List.sort`, e você pode contar com ela.

### Por Que o Java Usa para Objetos

- Comparar objetos é caro (textos, o seu `Comparator`), e o mergesort faz poucas comparações, perto do mínimo possível.
- Com objetos, ser estável faz diferença. Com `int`, dois iguais são idênticos.

O TimSort acrescenta uma boa ideia: dados reais costumam ter **pedaços já em ordem**. Ele acha esses pedaços e só os junta. É por isso que a lista em ordem custou `n - 1` comparações.

### Maior Que a Memória

Para ordenar 100 GB com 4 GB de memória: leia 4 GB, ordene e salve, 25 vezes. Depois abra os 25 arquivos e pegue o menor dos começos, com uma `PriorityQueue`. Cada arquivo é lido do começo ao fim, que é o que os discos fazem melhor. O PostgreSQL faz isso quando o `ORDER BY` não cabe no `work_mem`.

## Trade-offs

- **Precisa de outro array** do mesmo tamanho.
- **Sempre O(n log n)**, sem sorte e sem caso ruim.
- **Com números na memória, o [quicksort](quicksort) é mais rápido**: 314 ms contra 419 ms para 5 milhões.
- **Em paralelo, divide bem**: o `Arrays.parallelSort` usa a ideia, e só vale a pena para muitos milhares de itens.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 2.2 "Mergesort", pp. 270-287 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 2 "Getting Started", Seção 2.3, pp. 34-40 — book
- [Princeton Algorithms, 4th Ed. — Mergesort (companion site)](https://algs4.cs.princeton.edu/22mergesort/) — doc
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
