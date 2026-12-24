---
version: 1.1
updatedAt: 2026-12-24
title: "Dois Ponteiros: Varreduras Convergentes e Fast/Slow"
description: "Achar dois números com uma certa soma entre 200 mil levou 4 segundos com dois laços e 0,16 ms com dois ponteiros. Por que é seguro descartar um número sem testar, e o que quebra se a lista não está em ordem."
---
## Objetivo

Uma lista em ordem, com 200 mil números. Existem dois que somam um certo valor? Quando não existem, o código precisa olhar tudo. Medido no Java 25:

| Como | 50 mil | 200 mil |
|---|---|---|
| Dois laços, testando todos os pares | 249 ms | **4.000 ms** |
| Busca binária para cada número | 1,8 ms | 7,1 ms |
| `HashMap` | 2,0 ms | 12,7 ms |
| Dois ponteiros | 0,04 ms | **0,16 ms** |

Dois ponteiros são duas posições que andam pela lista. Cada passo descarta um número para sempre, então são no máximo n passos.

Esta lição mostra por que descartar é seguro, e três jeitos de usar a ideia.

## Casos de Uso

- Achar pares em uma lista em ordem.
- Juntar duas listas em ordem, como faz o [mergesort](mergesort).
- Tirar itens repetidos sem criar outra lista.
- Descobrir se uma lista encadeada anda em círculo.

## Aprofundamento

### Um em cada ponta

```java
static int[] pairWithSum(int[] a, int target) {   // a is in ascending order
    int lo = 0, hi = a.length - 1;
    while (lo < hi) {
        long sum = (long) a[lo] + a[hi];
        if (sum == target) return new int[] {lo, hi};
        if (sum < target) lo++;   // a[lo] is too small even with the largest one
        else hi--;                // a[hi] is too large even with the smallest one
    }
    return null;
}
```

Procure 18 em `[2, 7, 11, 15]`:

| `lo` | `hi` | Soma | O que fazer |
|---|---|---|---|
| 2 | 15 | 17 | Pequena demais: mova o `lo` |
| 7 | 15 | 22 | Grande demais: mova o `hi` |
| 7 | 11 | 18 | Achou |

### Por que é seguro descartar

No primeiro passo, 2 + 15 é pequeno demais. O 15 é o **maior** disponível. Então o 2 não serve com ninguém, e pode sair sem mais testes. No segundo, o 7 é o menor disponível, e mesmo assim 7 + 15 é grande demais. Então o 15 pode sair.

Esse raciocínio é o que faz o algoritmo estar certo. Em um problema novo, pergunte: **o que este passo prova sobre o item que estou descartando?** Se não houver resposta, dois ponteiros não servem ali.

### Se a lista não está em ordem

Com `[5, 1, 4]` e alvo 5, a resposta é 1 + 4. O código responde que não existe. Não há exceção nem aviso: ele só está errado.

Ordenar antes custa n × log n, e ainda é muito melhor que dois laços. Mas, se você precisa das posições originais, o `HashMap` é mais simples.

### Um lê, o outro escreve

Os dois podem começar do mesmo lado. Aqui um ponteiro lê tudo, e o outro marca onde escrever o próximo item bom:

```java
static int removeRepeated(int[] a) {   // a is in ascending order
    int write = 0;
    for (int read = 0; read < a.length; read++)
        if (write == 0 || a[read] != a[write - 1]) a[write++] = a[read];
    return write;   // the answer is in a[0] .. a[write - 1]
}
```

`[1, 1, 2, 2, 2, 3]` vira `[1, 2, 3]` no começo do mesmo array, e o método devolve 3. Nenhuma outra lista foi criada. Serve para filtrar qualquer coisa: só a condição muda.

### Um lento, o outro rápido

Uma lista encadeada termina, ou volta para um item anterior? Um ponteiro anda 1 passo, o outro 2. Se há um fim, o rápido chega lá. Se há um círculo, o rápido alcança o lento, porque a distância entre eles cai 1 a cada passo.

```java
static boolean hasCycle(Node head) {
    Node slow = head, fast = head;
    while (fast != null && fast.next != null) {
        slow = slow.next;
        fast = fast.next.next;
        if (slow == fast) return true;
    }
    return false;
}
```

Com 5 milhões de itens, comparado com guardar os já visitados:

| Como | Tempo | Memória extra |
|---|---|---|
| Conjunto de visitados | 995 ms | 69 MB |
| Lento e rápido | **14 ms** | nenhuma |

## Trade-offs

- **Precisa de uma ordem**: ou de outra propriedade que permita descartar. Sem ela, use um `HashMap`.
- **Estouro**: com `int`, 2 bilhões + 2 bilhões dá -294.967.296, e o ponteiro anda para o lado errado. Por isso o código soma com `long`.
- **Todos os pares, e não só um**: ao achar um, mova os dois ponteiros e continue. Com valores repetidos, decida se quer pular os iguais.
- **Três números**: fixe um, e use dois ponteiros no resto. É n², ainda muito melhor que n³.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Seção 2.2 "Mergesort," o método `merge()` — a técnica de dois ponteiros totalmente explicada como o núcleo da fusão de dois arrays ordenados — book
- Donald E. Knuth, *The Art of Computer Programming, Volume 2: Seminumerical Algorithms*, 3ª Edição (Addison-Wesley, 1997) — Seção 3.1, Exercício 6 credita o algoritmo de detecção de ciclo popularizado como "tortoise and hare" — book
