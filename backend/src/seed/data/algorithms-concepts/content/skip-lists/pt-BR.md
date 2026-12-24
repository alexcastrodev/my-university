---
version: 1.1
updatedAt: 2026-12-24
title: "Skip Lists: Uma Alternativa Probabilística às Árvores Balanceadas"
description: "Com 4 threads, um TreeMap com trava fez 1,2 milhão de operações por segundo, e uma skip list, 5,8 milhões. Com 1 thread, o TreeMap ganha. Como uma moeda substitui as rotações de uma árvore."
---
## Objetivo

Um mapa em ordem, com 1 milhão de chaves, usado por várias threads (80% leituras e 20% escritas). Milhões de operações por segundo, no Java 25:

| Threads | `TreeMap` com trava | `ConcurrentSkipListMap` |
|---|---|---|
| 1 | **2,8** | 1,7 |
| 2 | 1,3 | 3,0 |
| 4 | 1,2 | **5,8** |

Com uma thread, a árvore ganha. Com várias, elas esperam umas pelas outras, e fica **pior**. A **skip list** cresce com as threads.

Ela é uma lista encadeada com atalhos. Quem decide onde ficam os atalhos é uma moeda.

Esta lição mostra como buscar, como adicionar, e por que a sorte basta.

## Casos de Uso

- `ConcurrentSkipListMap` e `ConcurrentSkipListSet`, em Java.
- Os conjuntos ordenados do Redis, e a parte em memória de bancos como o RocksDB.

## Aprofundamento

### Trens expressos

Em uma lista encadeada comum, para chegar ao fim você passa por todos os itens. Agora acrescente linhas que param em menos estações:

```
nível 3:  3 ----------------------> 21
nível 2:  3 ------> 9 ------------> 21 ------> 26
nível 1:  3 -> 6 -> 9 -> 12 -> 19 -> 21 -> 25 -> 26
```

Para achar o 25, comece no alto:

1. Nível 3: vá ao 3, depois ao 21. Depois dele não há nada. Desça.
2. Nível 2: o próximo é 26, que passa do 25. Desça.
3. Nível 1: o próximo é 25. Achou.

A regra é: **vá para a direita enquanto não passar; se for passar, desça**.

### A moeda

Quais itens têm atalho? Manter exatamente a metade em cada nível exigiria rearrumar tudo a cada item novo. A ideia de William Pugh, de 1990: **jogue uma moeda**. Todo item está no nível 1. Se der cara, ele também está no nível 2. Cara de novo, nível 3. Coroa, pare.

Em média, metade dos itens chega ao nível 2, um quarto chega ao nível 3, e assim por diante. Ninguém rearruma nada.

```java
static class SkipList {
    static class Node {
        final int key;
        final Node[] next;
        Node(int key, int levels) { this.key = key; next = new Node[levels]; }
    }
    static final int MAX = 32;
    final Node head = new Node(Integer.MIN_VALUE, MAX);

    boolean contains(int key) {
        Node n = head;
        for (int level = MAX - 1; level >= 0; level--)
            while (n.next[level] != null && n.next[level].key < key) n = n.next[level];
        n = n.next[0];
        return n != null && n.key == key;
    }

    boolean add(int key) {
        Node[] before = new Node[MAX];
        Node n = head;
        for (int level = MAX - 1; level >= 0; level--) {
            while (n.next[level] != null && n.next[level].key < key) n = n.next[level];
            before[level] = n;               // where we went down
        }
        if (n.next[0] != null && n.next[0].key == key) return false;

        int levels = 1;
        while (levels < MAX && ThreadLocalRandom.current().nextBoolean()) levels++;   // the coin
        Node added = new Node(key, levels);
        for (int level = 0; level < levels; level++) {
            added.next[level] = before[level].next[level];
            before[level].next[level] = added;
        }
        return true;
    }
}
```

Para adicionar, a busca guarda onde desceu em cada nível. O item novo entra logo depois desses pontos. Só os vizinhos dele mudam, e por isso várias threads podem trabalhar ao mesmo tempo em partes diferentes. (Este código é para uma thread. A versão do JDK faz cada mudança com uma operação atômica.)

### A moeda funciona?

Com 1 milhão de chaves:

| | Esperado | Medido |
|---|---|---|
| Itens só no nível 1 | 500.000 | 499.000 |
| Ligações por item | 2 | 2,002 |
| Nível mais alto | cerca de 20 | 19 |
| Passos por busca | cerca de 40 | 38 |

Com tantas jogadas, a sorte vira quase uma certeza. Não existe ordem de chegada ruim, porque a moeda não olha para a chave.

## Trade-offs

- **Com uma thread, uma árvore é mais rápida**: ler 1 milhão de chaves levou 391 ms com o `TreeMap` e 817 ms com o `ConcurrentSkipListMap`. Cada passo da skip list pode estar longe na memória.
- **Não há garantia, só probabilidade**: uma sequência muito ruim de moedas é possível, mas com muitos itens isso praticamente nunca acontece.
- **`size()` percorre tudo** no `ConcurrentSkipListMap`. Não chame dentro de um laço.
- **Se não precisa de ordem**: o `ConcurrentHashMap` é a primeira escolha.
- **Menos atalhos**: com chance de 1/4 em vez de 1/2, são 1,33 ligação por item em vez de 2, com alguns passos a mais. O Redis faz assim.

## Documentation Links

- [William Pugh, "Skip Lists: A Probabilistic Alternative to Balanced Trees," *Communications of the ACM*, Vol. 33, No. 6 (junho de 1990), pp. 668–676](https://dl.acm.org/doi/10.1145/78973.78977) — doc
- [Skip Lists: A Probabilistic Alternative to Balanced Trees — cópia hospedada gratuitamente do artigo original de Pugh (cs.umd.edu)](https://ftp.cs.umd.edu/pub/skipLists/skiplists.pdf) — doc
- [Skip list — Wikipedia](https://en.wikipedia.org/wiki/Skip_list) — doc
