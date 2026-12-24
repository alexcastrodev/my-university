---
version: 1.1
updatedAt: 2026-12-24
title: "Tries: Chaves de String como Caminhos, Não Comparações"
description: "Para completar o que alguém digita, uma trie com 1 milhão de palavras usou 548 MB. Um TreeSet com as mesmas palavras usou 39 MB além dos textos, e foi igualmente rápido. Como uma trie funciona, e quando vale a pena."
---
## Objetivo

Alguém digita `cas`, e você quer sugerir as palavras que começam com isso. A estrutura que todos os livros mostram para isso é a **trie**: uma árvore em que cada passo é uma letra.

Fiz uma com 1 milhão de palavras aleatórias, no Java 25, e comparei com um `TreeSet`, que já vem com o Java:

| | Trie | `TreeSet` |
|---|---|---|
| Memória | **548 MB** | 39 MB, mais 56 MB dos textos |
| 1.000 buscas, 10 sugestões cada | 2,45 ms | **2,01 ms** |
| Código para escrever | cerca de 40 linhas | 5 linhas |

Neste caso, a trie perdeu em tudo. Esta lição mostra como ela funciona, por que ainda é útil, e o que usar para sugestões.

## Casos de Uso

- Sugerir palavras enquanto alguém digita.
- Achar a rota de um endereço IP: o prefixo mais longo ganha.
- Achar quais palavras de um dicionário aparecem em um texto.

## Aprofundamento

### Cada passo é uma letra

As palavras `casa`, `caso` e `cor`:

```mermaid
graph TD
  R(("início")) -->|c| C(( ))
  C -->|a| A(( ))
  A -->|s| S(( ))
  S -->|a| W1["casa"]
  S -->|o| W2["caso"]
  C -->|o| O(( ))
  O -->|r| W3["cor"]
```

O começo `cas` é guardado só uma vez. Para achar uma palavra, siga as letras dela. O número de passos é o **tamanho da palavra**, com 10 palavras ou com 10 milhões.

Cada nó também diz se uma palavra termina ali. Sem isso, você não saberia se `cas` é uma palavra ou só o começo de outra.

### O código

```java
class Trie {
    private static class Node {
        final TreeMap<Character, Node> next = new TreeMap<>();
        boolean word;
    }
    private final Node root = new Node();

    void add(String text) {
        Node now = root;
        for (char c : text.toCharArray()) now = now.next.computeIfAbsent(c, k -> new Node());
        now.word = true;
    }

    List<String> startingWith(String prefix, int limit) {
        Node now = root;
        for (char c : prefix.toCharArray()) {
            now = now.next.get(c);
            if (now == null) return List.of();
        }
        var found = new ArrayList<String>();
        collect(now, new StringBuilder(prefix), limit, found);
        return found;
    }

    private void collect(Node now, StringBuilder text, int limit, List<String> found) {
        if (found.size() == limit) return;
        if (now.word) found.add(text.toString());
        now.next.forEach((letter, node) -> {
            text.append(letter);
            collect(node, text, limit, found);
            text.setLength(text.length() - 1);
        });
    }
}
```

### De onde vêm 548 MB

Cada nó é um objeto, com o seu próprio mapa dentro. E a maioria dos nós serve a uma única palavra: depois das primeiras letras, os caminhos não se encontram mais.

Versões reais economizam memória juntando um caminho sem bifurcações em um único nó. É a trie **comprimida**, ou radix tree. O PostgreSQL tem uma no índice SP-GiST, e o kernel do Linux usa uma para rotas IP.

### O jeito simples

Em uma lista ordenada, todas as palavras com o mesmo começo estão **juntas**. Ache a primeira, e continue enquanto o começo for o mesmo:

```java
static List<String> startingWith(TreeSet<String> words, String prefix, int limit) {
    return words.tailSet(prefix).stream()
            .takeWhile(w -> w.startsWith(prefix))
            .limit(limit)
            .toList();
}
```

É a mesma ideia da [busca binária](binary-search), e funciona em qualquer estrutura ordenada. É também assim que um banco de dados usa um índice comum para `LIKE 'cas%'`.

Se as palavras não mudam, um `String[]` ordenado ocupa ainda menos memória.

### Quando a trie ganha

- **O prefixo mais longo**: para o endereço 10.1.2.3, ache a rota mais específica. A trie a encontra em uma descida.
- **Muitas palavras ao mesmo tempo**: percorra um texto uma vez, e ache todas as palavras de um dicionário. É o algoritmo de Aho-Corasick, feito sobre uma trie.
- **Digitar uma letra por vez**: guarde o nó atual, e cada letra nova é só um passo.

## Trade-offs

- **Para sugestões, comece com uma estrutura ordenada**: `TreeSet`, um array ordenado, ou o índice do banco.
- **As melhores sugestões não são as primeiras do alfabeto**: as pessoas querem as mais usadas. Isso precisa de um peso para cada palavra.
- **Acentos e maiúsculas**: guarde uma versão normalizada, e mostre a original.
- **Erros de digitação**: uma trie procura o começo exato. Para erros, veja a [distância de edição](edit-distance-levenshtein), ou use um motor de busca.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 5.2 "Tries", pp. 730-753 — book
- [Princeton Algorithms, 4th Ed. — Tries (companion site)](https://algs4.cs.princeton.edu/52trie/) — doc
