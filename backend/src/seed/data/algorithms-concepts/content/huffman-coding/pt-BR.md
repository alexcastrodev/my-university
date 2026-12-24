---
version: 1.1
updatedAt: 2026-12-24
title: Codificação de Huffman
description: "O texto destas lições foi de 861 KB para 538 KB só dando códigos curtos às letras comuns. Como montar o melhor código juntando as duas mais raras, e por que o zip ainda faz melhor."
---
## Objetivo

Em um arquivo de texto comum, cada letra ocupa 8 bits. O `e`, que aparece o tempo todo, ocupa o mesmo que o `z`. É um desperdício.

A codificação de **Huffman** dá códigos curtos às letras comuns, e longos às raras. Usei no texto em inglês das lições de algoritmos deste site, no Java 25:

| Conteúdo | Tamanho |
|---|---|
| Texto original | 861 KB |
| Com Huffman | **538 KB** (63%) |
| Com `Deflater`, o método do zip | 298 KB (35%) |

O espaço recebeu o código `111`, com 3 bits. O `e`, `1100`. E o `z`, `1010100110`, com 10.

Esta lição mostra como montar esses códigos, e o que o zip faz além disso.

## Casos de Uso

- É uma parte dos formatos ZIP, gzip, PNG e JPEG.
- O HTTP/2 usa uma tabela fixa de Huffman para diminuir cabeçalhos.

## Aprofundamento

### Códigos sem separação

Se `a` é `0` e `b` é `01`, o que é `01`? Pode ser `b`, ou `a` seguido de outra coisa. A regra que evita isso: **nenhum código é o começo de outro**. Aí você pode escrever tudo junto, sem separadores.

É fácil garantir isso com uma árvore. Cada letra fica na ponta de um galho. Esquerda é `0`, direita é `1`. Como nenhuma letra está no meio do caminho de outra, nenhum código começa outro.

### Junte as duas mais raras

1. Conte quantas vezes cada letra aparece.
2. Pegue as duas mais raras, e junte em um nó novo, com a soma.
3. Devolva o nó, e repita até haver só um.

As raras são juntadas primeiro, e ficam no fundo, com códigos longos.

Para `abracadabra`: a aparece 5 vezes, b 2, r 2, c 1 e d 1.

```mermaid
graph TD
  R["11"] -->|0| A["a: 5"]
  R -->|1| N1["6"]
  N1 -->|0| B["b: 2"]
  N1 -->|1| N2["4"]
  N2 -->|0| RR["r: 2"]
  N2 -->|1| N3["2"]
  N3 -->|0| C["c: 1"]
  N3 -->|1| D["d: 1"]
```

Os códigos: a `0`, b `10`, r `110`, c `1110`, d `1111`. A palavra ocupa **23 bits**, em vez de 88.

### O código

```java
sealed interface Node { long count(); }
record Leaf(char letter, long count) implements Node {}
record Pair(Node left, Node right, long count) implements Node {}

static Map<Character, String> codes(String text) {
    var counts = new TreeMap<Character, Long>();
    for (char c : text.toCharArray()) counts.merge(c, 1L, Long::sum);

    var queue = new PriorityQueue<Node>(Comparator.comparingLong(Node::count));
    counts.forEach((letter, count) -> queue.add(new Leaf(letter, count)));
    while (queue.size() > 1) {                     // join the two rarest
        Node a = queue.remove(), b = queue.remove();
        queue.add(new Pair(a, b, a.count() + b.count()));
    }
    var codes = new TreeMap<Character, String>();
    if (!queue.isEmpty()) walk(queue.remove(), "", codes);
    return codes;
}

static void walk(Node node, String path, Map<Character, String> codes) {
    switch (node) {
        case Leaf leaf -> codes.put(leaf.letter(), path.isEmpty() ? "0" : path);
        case Pair pair -> { walk(pair.left(), path + "0", codes); walk(pair.right(), path + "1", codes); }
    }
}
```

O [heap](binary-heaps-and-heapsort) diz quais são as duas mais raras. Se o texto só tem uma letra diferente, o código dela seria vazio, então o programa usa `0`.

### Por que é o melhor

É um algoritmo [guloso](greedy-algorithms-activity-selection) que se pode provar. Em uma melhor árvore, as duas letras mais raras podem estar no fundo, lado a lado: se uma mais comum estivesse lá, trocá-las não deixaria o texto mais longo. Então juntá-las primeiro não faz mal.

Nenhum outro código que dá um código fixo a cada letra deixa o texto menor.

### O que o zip faz além disso

O Huffman olha cada letra sozinha. Ele não vê que a palavra `algorithm` aparece 658 vezes. O `Deflater` primeiro troca repetições por "copie 9 letras de 200 posições atrás", e **depois** usa Huffman. É daí que vêm os 35%.

### O que não comprime

Um milhão de bytes aleatórios, depois do Huffman, continuou com um milhão. Se todos aparecem o mesmo número de vezes, não há letra comum para favorecer. O mesmo acontece com arquivos que já estão comprimidos, como JPEG e MP4.

## Trade-offs

- **A tabela vai junto**: quem lê precisa dos códigos. Em textos pequenos, ela pode ocupar mais do que você economizou. Os tamanhos acima não a contam.
- **Duas passadas**: uma para contar, outra para escrever. Para dados contínuos, use uma tabela fixa ou blocos.
- **Bits inteiros**: uma letra que aparece 99% das vezes mereceria menos de 1 bit. A codificação aritmética e o ANS, usado pelo Zstandard, conseguem isso.
- **Não escreva o seu**: use o `java.util.zip`, ou uma biblioteca com Zstandard. Esta lição é para entender o que eles fazem.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 15.3 "Huffman codes", pp. 431-439](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
- [Robert Sedgewick, Kevin Wayne — Algorithms, 4th Edition, Section 5.5 "Data Compression" (Huffman coding), pp. 826-839](https://algs4.cs.princeton.edu/55compression/) — doc
- [java.util.zip.Deflater — o compressor baseado em DEFLATE do Java, que usa Huffman coding como um de seus dois estágios internos de compressão (junto com a eliminação de strings duplicadas LZ77)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/zip/Deflater.html) — doc
