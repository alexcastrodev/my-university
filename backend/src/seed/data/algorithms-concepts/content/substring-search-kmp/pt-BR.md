---
version: 1.1
updatedAt: 2026-12-24
title: "Busca de Substring: Da Força Bruta ao Knuth-Morris-Pratt"
description: "Procurar uma palavra em 1 milhão de letras fez 1 bilhão de comparações, e levou 299 ms com o indexOf do Java. O KMP levou 1,5 ms. Em texto comum, o indexOf ganha. Como nunca voltar atrás no texto."
---
## Objetivo

Procurar uma palavra em um texto parece simples: tente cada posição, e compare letra por letra. Quase sempre, a primeira letra já é diferente, e ele segue.

Mas existe um caso ruim. Procure mil `a` seguidos de `b`, em um texto com 1 milhão de `a` e um `b` no fim. No Java 25:

| Como | Caso ruim | Texto comum, 861 mil letras |
|---|---|---|
| Tentando cada posição | 1 bilhão de comparações, 994 ms | 905 mil comparações |
| `indexOf` do Java | 299 ms | **0,18 ms** |
| KMP | **1,5 ms** | 0,80 ms |

O **KMP**, de Knuth, Morris e Pratt, nunca volta atrás no texto. Ele garante o tempo, mas em texto comum o `indexOf` ganha. Esta lição mostra a ideia, e quando essa garantia importa.

## Casos de Uso

- Procurar em dados que chegam aos poucos e não podem ser lidos de novo.
- Textos com muita repetição, como DNA ou dados binários.
- Quando o texto e a palavra vêm de alguém que pode querer deixar o seu sistema lento.

## Aprofundamento

### O que você já sabe depois de um erro

Procure `ababaca`. Você acertou `ababa`, e a próxima letra está errada. O jeito simples anda uma posição e começa de novo.

Mas você já **sabe** quais são as últimas cinco letras do texto: `ababa`. O fim disso, `aba`, é igual ao começo da palavra. Então você pode continuar como se já tivesse acertado 3 letras. Não é preciso olhá-las de novo.

### A tabela

Para cada posição da palavra: se acertei até aqui, qual é o maior começo da palavra que também é o fim do que acertei?

| Letra | a | b | a | b | a | c | a |
|---|---|---|---|---|---|---|---|
| Manter | 0 | 0 | 1 | 2 | **3** | 0 | 1 |

Ela depende só da palavra, e é calculada uma vez.

### O código

```java
static int[] fallback(String word) {               // how much still matches after a mistake
    int[] keep = new int[word.length()];
    for (int i = 1, k = 0; i < word.length(); i++) {
        while (k > 0 && word.charAt(i) != word.charAt(k)) k = keep[k - 1];
        if (word.charAt(i) == word.charAt(k)) k++;
        keep[i] = k;
    }
    return keep;
}

static int indexOf(String text, String word) {
    if (word.isEmpty()) return 0;
    int[] keep = fallback(word);
    for (int i = 0, k = 0; i < text.length(); i++) {   // i never goes back
        while (k > 0 && text.charAt(i) != word.charAt(k)) k = keep[k - 1];
        if (text.charAt(i) == word.charAt(k)) k++;
        if (k == word.length()) return i - k + 1;
    }
    return -1;
}
```

O método `fallback` é quase igual à busca: é a palavra sendo procurada dentro dela mesma.

### Por que é rápido

O `i` só anda para a frente. E o `k`? Ele sobe no máximo 1 por letra, então não pode descer mais vezes do que subiu. No total, são no máximo 2 passos para cada letra do texto.

### Por que o indexOf ganha em texto comum

No texto comum, ele quase nunca acerta mais de uma ou duas letras, então não há o que aproveitar. E a JVM troca o `indexOf` por instruções do processador que comparam muitas letras de uma vez.

Por isso o Java não usa o KMP. O caso ruim existe, mas é raro em textos escritos por pessoas.

## Trade-offs

- **Use o `indexOf`**: troque só com um motivo. O caso ruim acima é um motivo, se outras pessoas escolhem os dados.
- **Muitas palavras**: rodar o KMP para cada uma é lento. O Aho-Corasick faz o mesmo com todas de uma vez, sobre uma [trie](tries-and-prefix-search).
- **Palavras grandes**: o [Boyer-Moore](boyer-moore-substring-search) pula pedaços do texto, e olha muito menos letras.
- **Todas as ocorrências**: depois de achar uma, continue com `k = keep[k - 1]`. Assim ele também acha as que se sobrepõem.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 5.3 "Substring Search", pp. 758-786 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 32 "String Matching", pp. 957-1002 — book
- [Princeton Algorithms, 4th Ed. — Substring Search (companion site)](https://algs4.cs.princeton.edu/53substring/) — doc
- [String — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/String.html) — doc
