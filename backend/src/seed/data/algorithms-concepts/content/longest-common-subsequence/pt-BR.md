---
version: 1.2
updatedAt: 2026-12-24
title: "Longest Common Subsequence: A Tabela de DP em 2D"
description: "Comparar dois textos de só 16 letras tentando tudo levou 758 milhões de chamadas. Uma tabela resolveu com 256 posições. É a ideia por trás do diff, e com 10 mil letras ela usa 400 MB."
---
## Objetivo

Você mudou um arquivo. O `git diff` mostra só as linhas que mudaram. Como ele sabe quais ficaram?

Ele procura a maior parte que as duas versões têm em comum, **na mesma ordem**, mesmo com outras coisas no meio. É a **maior subsequência comum**. O que sobra na versão antiga foi removido. O que sobra na nova foi adicionado.

Tentar todas as possibilidades não funciona. Medido no Java 25, com dois textos aleatórios:

| Letras em cada um | Chamadas, tentando tudo | Posições na tabela |
|---|---|---|
| 12 | 2.836.315 | 144 |
| 14 | 40.257.860 | 196 |
| 16 | **758.086.233** | **256** |

Esta lição mostra como preencher a tabela, e como tirar a resposta dela.

## Casos de Uso

- Mostrar a diferença entre duas versões de um arquivo.
- Comparar sequências de DNA.
- Juntar mudanças feitas por duas pessoas.

## Aprofundamento

### Olhe a última letra

Compare `CASA` e `CAIXA`. Olhe só o fim de cada uma:

- **As letras são iguais** (A e A): ela faz parte da resposta. Resolva o resto sem elas, e some 1.
- **São diferentes**: uma das duas não serve. Tire uma, depois a outra, e fique com o melhor.

Os mesmos pares de pedaços aparecem muitas vezes. Então é um caso para [programação dinâmica](dynamic-programming-fundamentals).

### A tabela

Cada posição guarda o tamanho da resposta para o começo de cada palavra:

| | - | C | A | I | X | A |
|---|---|---|---|---|---|---|
| **-** | 0 | 0 | 0 | 0 | 0 | 0 |
| **C** | 0 | 1 | 1 | 1 | 1 | 1 |
| **A** | 0 | 1 | 2 | 2 | 2 | 2 |
| **S** | 0 | 1 | 2 | 2 | 2 | 2 |
| **A** | 0 | 1 | 2 | 2 | 2 | 3 |

Quando as letras são iguais, é o valor da diagonal mais 1. Quando não, o maior entre o de cima e o da esquerda. A resposta está no último canto: **3**, que é `CAA`.

### O código

```java
static String lcs(String a, String b) {
    int[][] size = new int[a.length() + 1][b.length() + 1];
    for (int i = 1; i <= a.length(); i++)
        for (int j = 1; j <= b.length(); j++)
            size[i][j] = a.charAt(i - 1) == b.charAt(j - 1)
                    ? size[i - 1][j - 1] + 1
                    : Math.max(size[i - 1][j], size[i][j - 1]);

    var out = new StringBuilder();                 // walk back from the last cell
    for (int i = a.length(), j = b.length(); i > 0 && j > 0; ) {
        if (a.charAt(i - 1) == b.charAt(j - 1)) { out.append(a.charAt(i - 1)); i--; j--; }
        else if (size[i - 1][j] >= size[i][j - 1]) i--;
        else j--;
    }
    return out.reverse().toString();
}
```

A segunda parte sai do último canto e volta pelo mesmo caminho: em uma diagonal, a letra faz parte da resposta.

### Das letras ao diff

Troque as letras por linhas, e você tem um `diff`. As linhas da resposta não mudaram. As outras recebem `-` ou `+`.

O `git` usa por padrão outro algoritmo, de Myers, que procura a mesma coisa mas é rápido quando os dois arquivos são **quase iguais**. Esse é o caso comum.

Pode haver mais de uma resposta do mesmo tamanho. Por isso um `diff` às vezes está certo e é estranho: ele marca o `}` de outro método. Experimente `git diff --histogram`.

### A memória

Dois textos de 10 mil letras levaram 340 ms, mas a tabela ocupa **400 MB**. Se você só quer o tamanho, duas linhas bastam. Para ter também o texto, com pouca memória, procure o algoritmo de Hirschberg.

Antes de tudo, tire o começo e o fim que são iguais. Em arquivos reais, quase tudo vai embora.

## Trade-offs

- **Subsequência não é um trecho**: um trecho não tem buracos. `CAA` não está junto em nenhuma das duas palavras.
- **Tempo**: um tamanho vezes o outro. Dobrar os dois textos deixa 4 vezes mais lento.
- **Ela não vê uma troca nem uma mudança de lugar**: uma linha alterada aparece como removida e adicionada. Para letras, veja a [distância de edição](edit-distance-levenshtein).
- **Compare números, e não linhas**: troque cada linha diferente por um número antes de começar. A comparação fica muito mais barata.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4ª Edição (MIT Press, 2022) — Capítulo 14 "Dynamic Programming", Seção 14.4 "Longest common subsequence", pp. 393-399 — book
- [GNU diffutils manual — How diff Works](https://www.gnu.org/software/diffutils/manual/diffutils.html) — doc
