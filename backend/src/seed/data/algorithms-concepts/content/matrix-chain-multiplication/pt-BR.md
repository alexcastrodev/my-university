---
version: 1.1
updatedAt: 2026-12-24
title: "Matrix-Chain Multiplication: Encontrando a Parentetização Mais Barata"
description: "O mesmo produto de três matrizes levou 5,4 ms ou 0,11 ms, dependendo só de onde você põe os parênteses. Como achar a ordem mais barata entre mais de 1 bilhão, e onde isso aparece."
---
## Objetivo

Você precisa calcular A × B × C. O resultado é o mesmo se você fizer `(A × B) × C` ou `A × (B × C)`. O tempo, não:

| Ordem | Multiplicações | Tempo no Java 25 |
|---|---|---|
| `(A × B) × C` | 20.000.000 | 5,4 ms |
| `A × (B × C)` | **200.000** | **0,11 ms** |

A é 1.000 × 10, B é 10 × 1.000, e C é 1.000 × 10. A primeira ordem cria uma matriz com 1 milhão de posições no meio do caminho. A segunda cria uma com 100.

Com mais matrizes, o número de ordens explode: para 20, são 1,8 bilhão. Esta lição mostra como achar a melhor com [programação dinâmica](dynamic-programming-fundamentals).

## Casos de Uso

- Bibliotecas que multiplicam muitas matrizes: o `numpy.linalg.multi_dot` faz isso.
- Escolher a ordem dos joins em um banco de dados, que é um problema parecido.

## Aprofundamento

### Quanto custa uma multiplicação

Uma matriz de `a × b` por outra de `b × c` custa `a · b · c` multiplicações, e dá uma de `a × c`. O `b` do meio desaparece.

Então é bom se livrar cedo das dimensões grandes.

### Pense na última

Seja qual for a ordem, existe uma **última** multiplicação. Ela junta um pedaço da esquerda com um da direita:

`(A1 ... Ak) × (Ak+1 ... An)`

Se você soubesse o melhor `k`, só precisaria resolver cada pedaço do melhor jeito. Você não sabe, então teste todos. E os mesmos pedaços aparecem muitas vezes, então guarde as respostas.

### O código

`size` tem as dimensões em sequência. Para matrizes de 1.000 × 10, 10 × 1.000 e 1.000 × 10, é `{1000, 10, 1000, 10}`.

```java
static long cheapest(int[] size) {                 // matrix i has size[i] rows and size[i + 1] columns
    int n = size.length - 1;
    long[][] cost = new long[n][n];
    for (int length = 2; length <= n; length++)
        for (int i = 0; i + length <= n; i++) {
            int j = i + length - 1;
            cost[i][j] = Long.MAX_VALUE;
            for (int k = i; k < j; k++)            // the last multiplication splits here
                cost[i][j] = Math.min(cost[i][j],
                        cost[i][k] + cost[k + 1][j] + (long) size[i] * size[k + 1] * size[j + 1]);
        }
    return cost[0][n - 1];
}
```

Ele resolve primeiro os pedaços com 2 matrizes, depois os de 3, até todas. Essa ordem garante que os pedaços menores estão prontos.

| Matrizes | Ordens possíveis | Quanto leva para achar a melhor |
|---|---|---|
| 15 | 2,7 milhões | menos de 1 ms |
| 20 | 1,8 bilhão | menos de 1 ms |
| 500 | impossível de escrever | **27 ms** |

### Um exemplo mais longo

Quatro matrizes, com dimensões `{10, 1000, 10, 1000, 10}`. Da esquerda para a direita, são 300.000 multiplicações. A melhor ordem, `(A × B) × (C × D)`, precisa de 201.000.

### O padrão: intervalos

O que se guarda é a resposta para cada **trecho** de `i` a `j`, e cada um é dividido em algum ponto `k`. O mesmo padrão resolve outros problemas:

- a melhor árvore de busca, quando algumas chaves são mais usadas;
- o jeito mais barato de cortar uma barra em vários pontos;
- como entender uma frase com uma gramática ambígua.

Se o seu problema fala em "juntar vizinhos", tente esse padrão.

## Trade-offs

- **Ele só escolhe a ordem dos parênteses**: não muda as matrizes de lugar. A × B é diferente de B × A.
- **Tempo n³**: 500 matrizes são rápidas. Para milhares, há algoritmos mais rápidos.
- **Contar multiplicações é uma aproximação**: o cache e o processador também contam. No exemplo, 100 vezes menos multiplicações deram cerca de 50 vezes menos tempo.
- **Se todas são quadradas e do mesmo tamanho**, toda ordem custa o mesmo.

## Documentation Links

- [Introduction to Algorithms, 4th Edition](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Cormen, Leiserson, Rivest, Stein — Seção 14.2 "Matrix-chain multiplication", pp. 373-381 — doc
