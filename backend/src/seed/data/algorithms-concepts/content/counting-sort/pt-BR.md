---
version: 1.1
updatedAt: 2026-12-24
title: "Counting Sort: Quebrando o Limite Inferior dos Comparison Sorts"
description: "Ordenar 10 milhões de notas de 0 a 100 levou 163 ms com o Arrays.sort e 19 ms contando. Como ordenar sem comparar, como fazer isso dígito por dígito para números grandes, e quando contar é 370 vezes mais lento."
---
## Objetivo

Dez milhões de notas, de 0 a 100, para pôr em ordem. Medido no Java 25:

| Como | Tempo |
|---|---|
| `Arrays.sort` | 163 ms |
| Counting sort | **19 ms** |

São 10 milhões de itens, mas só 101 valores diferentes. Basta contar quantos há de cada valor. Nenhum item é comparado com outro.

Esta lição mostra como contar, como ordenar números grandes com a mesma ideia, e quando isso dá muito errado.

## Casos de Uso

- Notas, idades, dias do ano, códigos de status: números inteiros em um intervalo pequeno.
- Ordenar números grandes em partes, com o radix sort.
- Agrupar itens por categoria, mantendo a ordem dentro de cada uma.

## Aprofundamento

### Três passadas

```java
static int[] countingSort(int[] a, int max) {
    int[] end = new int[max + 1];
    for (int x : a) end[x]++;                              // how many of each value
    for (int v = 1; v <= max; v++) end[v] += end[v - 1];   // where each value ends
    int[] out = new int[a.length];
    for (int i = a.length - 1; i >= 0; i--) out[--end[a[i]]] = a[i];
    return out;
}
```

Com `[2, 5, 3, 0, 2, 3, 0, 3]`:

| Valor | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| Quantos há | 2 | 0 | 2 | 3 | 0 | 1 |
| Onde cada um termina | 2 | 2 | 4 | 7 | 7 | 8 |

A segunda linha, somada da esquerda para a direita, dá a terceira. Os 3 terminam em 7, então ficam nas posições 4, 5 e 6. A última passada põe cada item no lugar: `[0, 0, 2, 2, 3, 3, 3, 5]`.

Se o item é só um número, bastaria escrever 2 zeros, 2 dois, e assim por diante. A terceira passada importa quando cada número traz algo junto, como o nome do aluno.

### Por que ele vence o limite

Ordenar **comparando** precisa, no pior caso, de cerca de n × log n comparações. Nenhuma ideia esperta escapa disso. O counting sort não compara: ele usa o valor como um endereço no array. O limite não vale para ele.

O custo é **n + k**, onde k é o tamanho do intervalo. Se k for perto de n ou menor, ele é linear.

### Quando dá errado

Agora 10 mil números, de 0 a 100 milhões:

| Como | Tempo | Memória extra |
|---|---|---|
| `Arrays.sort` | **0,21 ms** | quase nenhuma |
| Counting sort | 79 ms | **400 MB** |

É cerca de 370 vezes mais lento. O código percorre 100 milhões de contadores para ordenar 10 mil itens. Antes de usar, olhe o intervalo, e não só quantos itens há.

### Números grandes: uma parte por vez

Um `int` tem 4 bytes. Cada byte vai de 0 a 255, um intervalo pequeno. Então ordene pelo último byte, depois pelo terceiro, pelo segundo, e pelo primeiro. Isso é o **radix sort**:

```java
static int[] radixSort(int[] a) {   // keys must be zero or more
    int[] from = a.clone(), to = new int[a.length];
    for (int shift = 0; shift < 32; shift += 8) {
        int[] end = new int[256];
        for (int x : from) end[(x >>> shift) & 255]++;
        for (int v = 1; v < 256; v++) end[v] += end[v - 1];
        for (int i = from.length - 1; i >= 0; i--)
            to[--end[(from[i] >>> shift) & 255]] = from[i];
        int[] t = from; from = to; to = t;
    }
    return from;
}
```

Com 10 milhões de números aleatórios de 0 a 2 bilhões, ele levou **89 ms**, contra 537 ms com o `Arrays.sort`.

### Itens iguais precisam manter a ordem

Depois de ordenar pelo último byte, a segunda passada não pode destruir essa ordem. Dois itens com o mesmo byte precisam sair na mesma ordem em que entraram. Uma ordenação que faz isso é **estável**.

Por isso o último laço vai **do fim para o começo**. Cada valor preenche seus lugares do último para o primeiro, então o último item precisa ser o primeiro a ser colocado. Mudei o laço para ir do começo para o fim: cada passada continuou ordenando pelo seu byte, mas o radix sort deu uma lista **errada**.

## Trade-offs

- **Só para números inteiros em um intervalo conhecido**: um valor fora do intervalo causa uma exceção. Um negativo também. Subtraia o mínimo antes, e some de volta depois.
- **Radix sort e negativos**: com `[3, -1, 2]`, o código acima dá `[2, 3, -1]`. O sinal fica no primeiro bit, e faz o número parecer grande. Inverta esse bit antes e depois.
- **Ele precisa de outro array do mesmo tamanho**: o `Arrays.sort` usa bem menos.
- **Comece pelo `Arrays.sort`**: ele funciona com qualquer intervalo. Mude só quando a ordenação for mesmo o que toma o tempo.

## Documentation Links

- [Introduction to Algorithms, 4th Edition — Cormen, Leiserson, Rivest, Stein](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Seção 8.2 "Counting sort", pp. 209-211 — doc
