---
version: 1.1
updatedAt: 2026-12-24
title: "Distância de Edição: A PD de Levenshtein e Alinhamento de Sequências"
description: "Comparar uma palavra digitada com outras 100 mil, para sugerir uma correção, levou 13 ms. Como contar o menor número de mudanças entre dois textos, e como fazer isso com duas linhas em vez de 400 MB."
---
## Objetivo

Alguém digita `algoritimo`. Como o programa sabe que a palavra mais próxima é `algoritmo`?

Contando mudanças. A **distância de edição**, ou distância de Levenshtein, é o menor número de operações que transforma um texto em outro. São três: **trocar** uma letra, **inserir** uma, e **apagar** uma.

| De | Para | Distância | Mudanças |
|---|---|---|---|
| `algoritimo` | `algoritmo` | 1 | apagar um `i` |
| `casa` | `massa` | 2 | trocar `c` por `m`, inserir um `s` |
| `kitten` | `sitting` | 3 | duas trocas e uma inserção |

Comparar uma palavra com outras **100 mil** levou 13 ms no Java 25. Para muitos sistemas, esta versão simples basta.

## Casos de Uso

- "Você quis dizer...?" em uma busca ou em um comando.
- Achar registros da mesma pessoa escritos de formas diferentes.
- Comparar sequências de DNA.

## Aprofundamento

### Olhe a última letra

Como na [maior subsequência comum](longest-common-subsequence), compare os finais:

- **Iguais**: não custam nada. Vá para o resto.
- **Diferentes**: tente as três operações, escolha a mais barata, e some 1.

### A tabela

Cada posição guarda a distância entre os começos das duas palavras:

| | - | M | A | S | S | A |
|---|---|---|---|---|---|---|
| **-** | 0 | 1 | 2 | 3 | 4 | 5 |
| **C** | 1 | 1 | 2 | 3 | 4 | 5 |
| **A** | 2 | 2 | 1 | 2 | 3 | 4 |
| **S** | 3 | 3 | 2 | 1 | 2 | 3 |
| **A** | 4 | 4 | 3 | 2 | 2 | 2 |

A primeira linha e a primeira coluna são fáceis: de nada até `MAS` são 3 inserções. Em cada uma das outras, escolha o menor de três:

- diagonal, mais 1 se as letras são diferentes: trocar;
- acima, mais 1: apagar;
- esquerda, mais 1: inserir.

A resposta está no último canto: **2**.

### Só duas linhas

Cada linha usa só a de cima. Então não é preciso guardar a tabela inteira:

```java
static int distance(String a, String b) {
    int[] above = new int[b.length() + 1], row = new int[b.length() + 1];
    for (int j = 0; j <= b.length(); j++) above[j] = j;      // from nothing: insert j letters
    for (int i = 1; i <= a.length(); i++) {
        row[0] = i;                                          // to nothing: delete i letters
        for (int j = 1; j <= b.length(); j++) {
            int change = above[j - 1] + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1);
            row[j] = Math.min(change, 1 + Math.min(above[j], row[j - 1]));
        }
        int[] swap = above; above = row; row = swap;
    }
    return above[b.length()];
}
```

Com dois textos de 10 mil letras, levou 99 ms, com dois arrays pequenos. A tabela inteira ocuparia 400 MB.

Se você precisa saber **quais** mudanças fazer, aí sim precisa da tabela, para andar para trás.

### Para sugerir correções

- **Limite a distância**: para uma palavra de 4 letras, uma distância de 3 é outra palavra. Use 1 para palavras curtas, e 2 para longas.
- **Compare o tamanho antes**: se os comprimentos diferem em 3, a distância é de pelo menos 3. Não é preciso calcular.
- **Desempate pelo uso**: entre as palavras à mesma distância, sugira a mais comum.
- **Milhões de palavras**: use um índice. O PostgreSQL tem o `pg_trgm`, e o Elasticsearch e o Meilisearch já aceitam erros de digitação.

## Trade-offs

- **Letras invertidas custam 2**: `csaa` por `casa` é um erro de digitação muito comum. A versão de Damerau-Levenshtein conta como 1.
- **Tudo custa o mesmo**: para um teclado, trocar teclas vizinhas poderia custar menos. É fácil de mudar no código.
- **Letras, e não significado**: `gato` e `pato` estão à distância 1. `carro` e `automóvel` estão muito longe.
- **Acentos e emoji**: o `charAt` separa alguns caracteres em dois. Normalize o texto antes.
- **Textos longos**: o tempo é um tamanho vezes o outro. Para documentos, compare linhas ou palavras.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4th Edition (MIT Press, 2022)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Chapter 14 "Dynamic Programming", Problem 14-5 "Edit distance", pp. 409-411 — book
- [NIST Dictionary of Algorithms and Data Structures — Levenshtein distance](https://xlinux.nist.gov/dads/HTML/Levenshtein.html) — doc
