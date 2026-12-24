---
version: 1.1
updatedAt: 2026-12-24
title: "Binary Heaps e Heapsort: Ordem de Prioridade Baseada em Array"
description: "Tirar o menor de 100 mil itens, um por um, levou 2,5 segundos percorrendo uma lista e 15 ms com um heap. Como uma árvore cabe em um array, por que montar tudo de uma vez é mais barato, e as armadilhas da PriorityQueue."
---
## Objetivo

Você tem 100 mil itens e precisa sempre do **menor**, um depois do outro, até acabar. Medido no Java 25:

| Como | Tempo |
|---|---|
| Percorrendo a lista toda vez | 2.533 ms |
| Heap (`PriorityQueue`) | **15 ms** |

Um **heap** não mantém tudo em ordem. Ele garante só uma coisa: o menor está no topo. Isso custa muito menos, e muitas vezes é tudo de que você precisa.

Esta lição mostra como ele funciona por dentro, como usá-lo para ordenar, e as armadilhas da `PriorityQueue`.

## Casos de Uso

- Uma fila em que o mais urgente passa na frente.
- Achar o caminho mais curto, com o [Dijkstra](dijkstra-shortest-paths).
- Os 100 maiores entre milhões, com pouca memória.
- Juntar muitos arquivos que já estão em ordem.

## Aprofundamento

### Uma árvore dentro de um array

A regra: cada **pai** é menor ou igual aos filhos. Nada é dito sobre os irmãos.

```mermaid
graph TD
  A["1 (posição 0)"] --> B["2 (1)"]
  A --> C["4 (2)"]
  B --> D["5 (3)"]
  B --> E["3 (4)"]
```

A árvore é preenchida nível por nível, sem buracos. Então não é preciso ter ligações entre os nós: uma conta dá a posição.

- filhos de `i`: `2i + 1` e `2i + 2`;
- pai de `i`: `(i - 1) / 2`.

### Adicionar e remover

**Adicionar**: ponha no fim, e deixe subir enquanto for menor que o pai. **Remover o menor**: tire o topo, traga o último para o lugar dele, e deixe descer, sempre para o lado do menor filho.

```java
static class MinHeap {
    int[] a = new int[16];
    int size;

    void add(int x) {
        if (size == a.length) a = Arrays.copyOf(a, size * 2);
        int i = size++;
        while (i > 0 && a[(i - 1) / 2] > x) {   // the parent is larger: it comes down
            a[i] = a[(i - 1) / 2];
            i = (i - 1) / 2;
        }
        a[i] = x;
    }

    int removeMin() {
        if (size == 0) throw new NoSuchElementException();
        int min = a[0], x = a[--size], i = 0;
        while (2 * i + 1 < size) {
            int child = 2 * i + 1;
            if (child + 1 < size && a[child + 1] < a[child]) child++;   // the smaller child
            if (a[child] >= x) break;
            a[i] = a[child];
            i = child;
        }
        a[i] = x;
        return min;
    }
}
```

Cada operação anda no máximo um caminho do topo até embaixo. Com 1 milhão de itens, são 20 níveis.

### Montar de uma vez é mais barato

Há dois jeitos de transformar uma lista em heap. Com 1 milhão de itens, do maior para o menor:

| Como | Comparações |
|---|---|
| Adicionando um por um | 17.951.445 |
| Montando de uma vez | **1.999.974** |

Adicionando um por um, metade dos itens entra no último nível e pode subir todos os 20. Montando de uma vez, cada pai desce, do último até o primeiro. Metade dos itens não tem filhos e não faz nada. Um quarto desce no máximo 1 nível. Poucos vão longe, e o total é proporcional a n.

Em Java, `new PriorityQueue<>(lista)` monta de uma vez. O método `addAll`, no mesmo teste, fez as mesmas 17.951.445 comparações de adicionar um por um.

### Heapsort

Com o **maior** no topo, ordene sem outro array: troque o topo com o último, diminua o heap, e deixe o novo topo descer.

```java
static void heapsort(int[] a) {
    int n = a.length;
    for (int i = n / 2 - 1; i >= 0; i--) sink(a, i, n);   // build the heap, largest on top
    for (int end = n - 1; end > 0; end--) {
        int max = a[0];
        a[0] = a[end];
        a[end] = max;          // the largest goes to its final place
        sink(a, 0, end);
    }
}

static void sink(int[] a, int i, int size) {
    int x = a[i];
    while (2 * i + 1 < size) {
        int child = 2 * i + 1;
        if (child + 1 < size && a[child + 1] > a[child]) child++;
        if (a[child] <= x) break;
        a[i] = a[child];
        i = child;
    }
    a[i] = x;
}
```

```viz
type: moves
mark 2 | Primeiro, monte o heap, do último pai até o primeiro.
swap 1 3 | 1 é menor que seu filho 5: ele desce.
swap 0 2 | 3 é menor que seu filho 6: ele desce.
swap 2 5 | 3 é menor que seu filho 4: ele desce.
mark 0 | O heap está pronto: o maior, 6, está no começo.
swap 0 5 | 6 vai para o lugar final.
swap 0 1 | 3 é menor que seu filho 5: ele desce.
swap 0 4 | 5 vai para o lugar final.
swap 0 2 | 2 é menor que seu filho 4: ele desce.
swap 0 3 | 4 vai para o lugar final.
swap 0 1 | 1 é menor que seu filho 3: ele desce.
swap 0 2 | 3 vai para o lugar final.
swap 0 1 | 2 vai para o lugar final.
mark 0 | Tudo está em ordem.
---
3
1
6
5
2
4
```

É sempre n × log n, sem caso ruim e sem memória extra. Mas, com 10 milhões de números, levou **1.342 ms**, e o `Arrays.sort`, 539 ms. O heap pula para posições distantes do array, e o cache do processador ajuda pouco. Por isso ele é mais usado como rede de segurança, quando o [quicksort](quicksort) começa a ir mal.

### Armadilhas da PriorityQueue

- **Percorrer não dá a ordem**: uma fila com 5, 1, 4, 2, 3 aparece como `[1, 2, 4, 5, 3]`. Só o `poll` dá a ordem.
- **Não mude a prioridade de um item lá dentro**: mudei um item de 5 para 0, e o `poll` deu o 1. O heap não sabe que algo mudou. Remova, mude, e adicione de novo.
- **`remove(item)` e `contains` são lentos**: eles percorrem tudo.
- **Empates não têm ordem**: se quem chegou primeiro deve sair primeiro, inclua um número de chegada na comparação.

## Trade-offs

- **Só o menor é rápido**: para achar qualquer outro, use uma [árvore](red-black-trees) ou uma [tabela hash](hash-tables-chaining-and-open-addressing).
- **O menor ou o maior, não os dois**: a `PriorityQueue` começa pelo menor. Para o maior, use `Comparator.reverseOrder()`.
- **Várias threads**: use a `PriorityBlockingQueue`.
- **Todos os itens de uma vez**: se eles já estão todos ali e você quer todos em ordem, apenas ordene.

## Documentation Links

- [Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 2.4 "Priority Queues", pp. 308-327](https://algs4.cs.princeton.edu/24pq/) — book
- [Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 6 "Heapsort", pp. 161-181](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — book
- [PriorityQueue — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/PriorityQueue.html) — doc
