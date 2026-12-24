---
version: 1.1
updatedAt: 2026-12-24
title: "Floyd-Warshall: Caminhos Mínimos Entre Todos os Pares como Programação Dinâmica"
description: "A distância entre todos os pares de 1.000 lugares, em três laços, levou 222 ms. Com os laços na ordem errada, 60% das respostas saíram erradas, sem nenhum erro. Por que o lugar do meio vem primeiro."
---
## Objetivo

Qual é a distância entre **cada par** de lugares? O Floyd-Warshall responde com três laços e uma linha de conta. Para 1.000 lugares, é 1 milhão de distâncias. Levou 222 ms no Java 25.

É tão curto que parece impossível errar. Mas a ordem dos laços importa:

| Laço de fora | Distâncias erradas |
|---|---|
| O lugar do meio (`k`) | 0% |
| O começo (`i`), com o `k` por dentro | **60%** |

E não há exceção. A tabela simplesmente sai errada.

Esta lição mostra a ideia, por que o `k` vem primeiro, e até que tamanho vale a pena usar.

## Casos de Uso

- Uma tabela de distâncias entre todos os depósitos, ou todos os pontos de um mapa pequeno.
- Saber quem consegue chegar a quem, para todos os pares.
- Descobrir se há um ciclo negativo.

## Aprofundamento

### Permita um lugar a mais por vez

Comece com as estradas diretas. Agora permita que os caminhos passem pelo lugar 0. Alguns ficam mais curtos. Depois permita 0 e 1. Depois 0, 1 e 2. Quando todos forem permitidos, você tem a resposta.

Em cada passo, para cada par, só há duas possibilidades:

- o melhor caminho **não** passa pelo lugar novo `k`: nada muda;
- passa: ele vai de `i` a `k`, e de `k` a `j`. As duas partes já são conhecidas.

```java
static final long NONE = Long.MAX_VALUE / 4;   // "no road", with room to add

static void floydWarshall(long[][] d) {        // d[i][i] = 0, and NONE where there is no road
    int n = d.length;
    for (int k = 0; k < n; k++)                // the place in the middle comes first
        for (int i = 0; i < n; i++) {
            if (d[i][k] == NONE) continue;
            for (int j = 0; j < n; j++)
                if (d[k][j] != NONE) d[i][j] = Math.min(d[i][j], d[i][k] + d[k][j]);
        }
}
```

É [programação dinâmica](dynamic-programming-fundamentals): cada passo usa as respostas do anterior.

### Por que o k é o laço de fora

O passo `k` precisa de **todas** as distâncias usando os lugares anteriores a ele. Se o `k` é o laço de dentro, o código decide a distância de `i` a `j` uma única vez, quando as partes do caminho ainda não estão prontas. No meu teste com 500 lugares, 60% das distâncias saíram erradas.

Um jeito de lembrar: **primeiro quem está no meio, depois as pontas**.

### Até que tamanho

Dobrar os lugares multiplica o trabalho por 8. E a memória cresce com o quadrado.

| Lugares | 5 estradas por lugar | Memória da tabela |
|---|---|---|
| 500 | 29 ms | 2 MB |
| 1.000 | 222 ms | 8 MB |
| 2.000 | 1.837 ms | 32 MB |

Pela conta, 20 mil lugares precisariam de 3,2 GB e cerca de meia hora. Para grafos grandes com poucas estradas, veja o [algoritmo de Johnson](johnsons-algorithm-sparse-all-pairs).

### "Sem estrada" e estouro

É tentador usar `Integer.MAX_VALUE` para "não há estrada". Mas `Integer.MAX_VALUE + 5` dá -2.147.483.644, e o caminho impossível vira o melhor de todos. Por isso o código usa um valor menor, `NONE`, e confere antes de somar.

### Custos negativos

Funcionam. Se há um ciclo negativo, algum `d[i][i]` termina menor que 0: do lugar até ele mesmo, com ganho. Confira a diagonal no fim, porque o método não avisa.

## Trade-offs

- **Todos os pares ou um só começo**: para um só, use o [Dijkstra](dijkstra-shortest-paths).
- **Simples e previsível**: o tempo depende pouco do número de estradas. Com muitas estradas, é difícil de vencer.
- **Uma única mudança recalcula tudo**: se uma estrada muda, o mais fácil é rodar de novo.
- **O caminho**: ele dá só a distância. Para ter o caminho, guarde em outra tabela o próximo lugar de cada par.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 23.1 "Shortest paths and matrix multiplication", pp. 648-654 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 23.2 "The Floyd-Warshall algorithm", pp. 655-662 — book
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
