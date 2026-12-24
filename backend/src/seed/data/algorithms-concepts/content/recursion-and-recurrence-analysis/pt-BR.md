---
version: 1.1
updatedAt: 2026-12-24
title: "Recursão e Relações de Recorrência: Analisando Algoritmos Autorreferentes"
description: "Fibonacci de 45 fez 3,6 bilhões de chamadas, para 45 somas de trabalho real. Como pensar em recursão, quando ela é o melhor jeito, como calcular o custo, e por que uma lista de 100 mil pode derrubar o programa."
---
## Objetivo

`fib(45)` com a definição do livro, em Java 25:

| | Chamadas | Tempo |
|---|---|---|
| Recursiva | **3.672.623.805** | 3,9 s |
| Um laço com duas variáveis | | menos de 1 ms |

A resposta é a mesma: 1.134.903.170. A versão recursiva calcula `fib(2)` 701 milhões de vezes, sempre esquecendo o que já sabia.

**Recursão** é uma função que resolve uma versão menor do mesmo problema e usa a resposta. É o jeito mais natural de andar por pastas, comentários e árvores, e uma armadilha quando os pedaços se repetem.

## Casos de Uso

- Coisas dentro de coisas: pastas, categorias, comentários, JSON, HTML.
- Dividir para conquistar: [mergesort](mergesort), [quicksort](quicksort).
- Tentar e voltar atrás: [backtracking](backtracking).
- O primeiro rascunho de uma solução com [programação dinâmica](dynamic-programming-fundamentals).

## Aprofundamento

### Duas Partes

1. **Quando parar**: um caso tão pequeno que a resposta está pronta.
2. **Como reduzir**: um passo que sempre chega mais perto dele.

```java
static long fib(int n) {
    if (n < 2) return n;
    return fib(n - 1) + fib(n - 2);
}

static long fibFast(int n) {
    long a = 0, b = 1;
    for (int i = 0; i < n; i++) {
        long next = a + b;
        a = b;
        b = next;
    }
    return a;
}
```

Para escrever uma, não siga as chamadas de cabeça. **Confie** que a função já funciona para o caso menor, e escreva só a sua parte. Para uma pasta: "meu tamanho são meus arquivos, mais o total de cada filha".

```java
record Folder(String name, long bytes, List<Folder> children) {
    long total() {
        long sum = bytes;
        for (Folder child : children) sum += child.total();
        return sum;
    }
}
```

Com um laço, você precisaria de uma pilha própria. Aqui a recursão é mais clara, e cada pasta é visitada uma vez só.

### De Onde Vêm os Bilhões

```mermaid
flowchart TB
    A["fib(4)"] --> B["fib(3)"]
    A --> C["fib(2)"]
    B --> D["fib(2)"]
    B --> E["fib(1)"]
    C --> F["fib(1)"]
    C --> G["fib(0)"]
    D --> H["fib(1)"]
    D --> I["fib(0)"]
```

`fib(2)` está lá duas vezes. Cada degrau acima multiplica o total por 1,6. O problema não é a recursão: é **repetir**. Guarde cada resposta em um `Map` ou um array, e os 3,6 bilhões viram menos de 100.

### Calcular o Custo

Pergunte: em quantos pedaços, de que tamanho, e quanto trabalho para juntar?

| Forma | Custo | Exemplo |
|---|---|---|
| 1 pedaço, metade do tamanho | O(log n) | busca binária |
| 1 pedaço, um a menos | O(n) | percorrer uma lista |
| 2 pedaços, metade cada, trabalho constante | O(n) | visitar uma árvore |
| 2 pedaços, metade cada, trabalho de `n` | **O(n log n)** | mergesort |
| 2 pedaços, **um a menos** cada | **O(2ⁿ)** | Torres de Hanói |

As duas últimas linhas se parecem, e são mundos diferentes. Dividir pela metade acaba em 20 níveis para 1 milhão. Tirar um acaba em 1 milhão de níveis.

Para enxergar: desenhe os níveis. No mergesort, cada nível soma `n`, e há `log n` níveis. O *teorema mestre* é esse mesmo raciocínio, pronto para quaisquer números.

### A Pilha Acaba

Cada chamada esperando ocupa memória. No meu teste, com uma função sem variáveis:

| Pilha da thread | Chamadas até o `StackOverflowError` |
|---|---|
| Padrão | cerca de 45 mil |
| 64 MB | cerca de 2,5 milhões |

Com variáveis é bem menos, e o número muda de uma execução para outra. Percorrer uma lista com recursão funciona no teste com 100 itens e falha com 100 mil.

O Java não transforma uma recursão no fim da função em laço, como outras linguagens fazem. Se a profundidade **cresce com os dados**, use um laço, ou uma pilha própria (`ArrayDeque`). Se cresce com o logaritmo, não há risco.

E cuidado com dados de fora: um JSON com 100 mil `[` derruba um leitor recursivo. Limite a profundidade.

## Trade-offs

- **Recursão**: segue a forma dos dados, e usa a pilha.
- **Laço**: sem limite de profundidade, e confuso em árvores.
- **Guardar respostas**: troca memória por tempo. Só ajuda se os pedaços se repetem.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4ª Edição, Capítulo 4 "Divide-and-Conquer", Seções 4.3 "The substitution method", 4.4 "The recursion-tree method", e 4.5 "The master method", pp. 90-106](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — book
- [Robert Sedgewick, Kevin Wayne — Algorithms, 4ª Edição, Seção 2.2 "Mergesort" (análise de recorrência do tempo de execução do mergesort)](https://algs4.cs.princeton.edu/22mergesort/) — doc
- [Fibonacci number — Wikipedia (definição recursiva e a taxa de crescimento Θ(φⁿ) da avaliação recursiva ingênua)](https://en.wikipedia.org/wiki/Fibonacci_sequence) — doc
