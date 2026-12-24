---
version: 1.1
updatedAt: 2026-12-24
title: "Busca Binária: Lookup O(log n) em Array Ordenado"
description: "Entre 100 milhões de números, a busca binária levou 150 ns, e ir um por um, 11 ms. Como escrever sem os erros clássicos, como achar o primeiro dos repetidos, e onde mais usar a ideia."
---
## Objetivo

Achar um número em um array ordenado, em Java 25:

| Itens | Um por um | Binária |
|---|---|---|
| 8 | **1,6 ns** | 3,4 ns |
| 32 | **3,5 ns** | 5,0 ns |
| 128 | 14,6 ns | **11,2 ns** |
| 1 milhão | 94 µs | **69 ns** |
| 100 milhões | **11 ms** | **150 ns** |

Olhe o do meio. Se ele é menor do que você quer, jogue fora a primeira metade. Senão, jogue fora a segunda. Em 27 passos, 100 milhões viram um.

Só funciona se os dados estiverem **em ordem**. E com algumas dezenas de itens, ir um por um ganha.

## Casos de Uso

- Buscar em listas ordenadas, e achar os vizinhos: "o primeiro evento depois das 15h".
- Descobrir que versão trouxe um erro: o `git bisect` é uma busca binária.
- Achar o menor valor que funciona: quantos servidores bastam?
- Dentro de cada página de um [índice de banco](b-trees-disk-based-search).

## Aprofundamento

### A Versão Que Vale Decorar

Em vez de "ache o 3", responda **"onde está o primeiro que não é menor que 3?"**:

```java
static int firstAtLeast(int[] sorted, int target) {
    int lo = 0, hi = sorted.length;
    while (lo < hi) {
        int mid = (lo + hi) >>> 1;
        if (sorted[mid] < target) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}
```

```viz
type: moves
mark 4 | O meio é 7, não menor que 3: a resposta está aqui ou antes.
mark 2 | O meio é 3, não menor que 3: a resposta está aqui ou antes.
mark 1 | O meio é 3, não menor que 3: a resposta está aqui ou antes.
mark 0 | O meio é 1, menor que 3: a resposta está depois dele.
mark 1 | Nada mais para dividir: o primeiro 3 está na posição 1.
---
1
3
3
3
7
9
12
15
```

É mais útil que um sim ou não:

- Existe? `i < a.length && a[i] == target`.
- Quantos há? `firstAtLeast(a, 4) - firstAtLeast(a, 3)`.
- Onde inserir? Em `i`.

### Três Erros

**1. A soma estoura.** Com `lo` e `hi` em 1,5 e 1,6 bilhão:

| | Meio |
|---|---|
| `(lo + hi) / 2` | **-597.483.648** |
| `(lo + hi) >>> 1` | 1.550.000.000 |

Esse erro ficou no próprio Java por quase dez anos. Ninguém notou até haver arrays grandes o bastante.

**2. Nunca termina.** Se você usa `lo = mid`, com dois itens o meio é sempre o primeiro, e nada muda. Ou `lo = mid + 1` ou `hi = mid`: o intervalo precisa diminuir em todo passo.

**3. Misturar as bordas.** Decida se `hi` está incluído, e mantenha até o fim. Aqui **não está**: por isso começa em `sorted.length` e a condição é `<`.

### A da Biblioteca

O `Arrays.binarySearch` tem duas surpresas:

- **Repetidos**: em `{1, 3, 3, 3, 7}`, procurar o 3 devolveu a posição 2, e não a primeira. A documentação não promete qual.
- **Fora de ordem**: em `{5, 1, 4, 2, 3}`, procurar o 5 devolveu `-6`, "não existe". Sem exceção.

Quando não acha, ele devolve `-(posição) - 1`: o lugar em que entraria.

### Sem Array Nenhum

A ideia serve para qualquer pergunta que vai do **não** ao **sim** uma única vez:

| Pergunta | Não... sim |
|---|---|
| Desde que versão o teste falha? | passa, passa, **falha**, falha |
| Menor número de servidores que aguenta o pico? | não, não, **sim**, sim |
| Menor velocidade que chega a tempo? | não, **sim**, sim |

Troque `sorted[mid] < target` pela sua pergunta. Cada teste pode levar minutos, e com 1.000 opções você faz 10.

## Trade-offs

- **Ordenar custa.** Para uma busca só, ir um por um é mais barato que ordenar antes.
- **Se você só quer "está lá?"**, um `HashSet` costuma ser mais rápido. A busca binária ganha com intervalos, vizinhos e menos memória.
- **Inserir em um array ordenado** empurra todos os outros. Se os dados mudam o tempo todo, use um `TreeMap`.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 1.1 "Basic Programming Model", pp. 8-9 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 2 "Getting Started", Exercício 2.3-6, p. 45 — book
- [Arrays.binarySearch — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html#binarySearch(int%5B%5D,int)) — doc
