---
version: 1.1
updatedAt: 2026-12-24
title: "Árvores Rubro-Negras: Altura O(log n) Garantida"
description: "Com 1 milhão de chaves em ordem, uma árvore simples teria 1 milhão de níveis. O TreeMap tem 37. As regras de cores que garantem isso, como funciona uma rotação, e o código de uma inserção."
---
## Objetivo

Quantos níveis tem uma árvore com 1 milhão de chaves? Cada busca desce um nível por vez, então esse é o custo. Medido no Java 25:

| As chaves chegam | Ideal | `TreeMap` | [Árvore simples](binary-search-trees) |
|---|---|---|---|
| Embaralhadas | 20 | 24 | 49 a 53 |
| Em ordem | 20 | **37** | 1.000.000 |

O 1.000.000 é calculado: cada chave nova ficaria pendurada abaixo da anterior.

O `TreeMap` é uma **árvore rubro-negra**. É uma árvore de busca que pinta cada nó de vermelho ou preto, e se rearruma quando as cores quebram uma regra. As regras garantem que a altura nunca passa de cerca de 2 × log₂ n. Para 1 milhão, isso dá 40.

Esta lição mostra as regras, a rotação que conserta a árvore, e o código.

## Casos de Uso

- Entender o `TreeMap` e o `TreeSet`, e quando escolhê-los.
- Manter chaves em ordem com garantia de tempo, não importa como elas chegam.
- Entender o equilíbrio das [árvores B](b-trees-disk-based-search), usadas em bancos de dados: a ideia é a mesma.

## Aprofundamento

### As regras

1. Cada nó é vermelho ou preto.
2. A raiz é preta.
3. Um nó vermelho não tem filho vermelho.
4. Da raiz até qualquer lugar vazio, o número de nós **pretos** é o mesmo.

A regra 4 diz que, contando só os pretos, a árvore é perfeitamente igual. A regra 3 diz que os vermelhos nunca vêm dois seguidos. Então o caminho mais longo, alternando preto e vermelho, tem no máximo o **dobro** do mais curto, que só tem pretos.

### Rotação

Uma rotação troca um pai e um filho, sem quebrar a ordem das chaves:

```mermaid
graph LR
  subgraph B["Antes"]
    X["2"] --> A1["1"]
    X --> Y["4"]
    Y --> B1["3"]
    Y --> C1["5"]
  end
  subgraph D["Depois"]
    Y2["4"] --> X2["2"]
    Y2 --> C2["5"]
    X2 --> A2["1"]
    X2 --> B2["3"]
  end
  B --> D
```

O 4 subiu e o 2 desceu. O 3, que estava entre os dois, mudou de pai. Continua valendo que a esquerda é menor e a direita é maior. Só 3 ligações mudam, não importa o tamanho da árvore.

### O código

A versão do JDK tem muitos casos. Esta, de Robert Sedgewick, acrescenta uma regra: **vermelho só à esquerda**. Com ela, bastam 3 verificações:

```java
static class RedBlack {
    static class Node {
        int key;
        Node left, right;
        boolean red = true;   // a new node is always red
        Node(int key) { this.key = key; }
    }
    Node root;

    void add(int key) {
        root = add(root, key);
        root.red = false;
    }

    static boolean red(Node n) { return n != null && n.red; }

    static Node add(Node n, int key) {
        if (n == null) return new Node(key);
        if (key < n.key) n.left = add(n.left, key);
        else if (key > n.key) n.right = add(n.right, key);

        if (red(n.right) && !red(n.left)) n = rotateLeft(n);        // red only on the left
        if (red(n.left) && red(n.left.left)) n = rotateRight(n);    // two reds in a row
        if (red(n.left) && red(n.right)) {                          // two red children
            n.red = true;
            n.left.red = n.right.red = false;
        }
        return n;
    }

    static Node rotateLeft(Node n) {
        Node up = n.right;
        n.right = up.left;
        up.left = n;
        up.red = n.red;
        n.red = true;
        return up;
    }

    static Node rotateRight(Node n) {
        Node up = n.left;
        n.left = up.right;
        up.right = n;
        up.red = n.red;
        n.red = true;
        return up;
    }
}
```

Um nó novo entra vermelho porque isso não muda a contagem de pretos. No máximo, ele cria dois vermelhos seguidos, e isso é consertado no caminho de volta.

### Veja acontecer

As chaves de 1 a 5, em ordem, que seriam o pior caso em uma árvore simples:

```viz
type: tree
insert 1 1 color=red | 1 entra como vermelho.
recolor 1 black | A raiz é sempre preta.
insert 2 2 parent=1 side=right color=red | 2 entra como vermelho.
rotate-left 1 | O vermelho está à direita: gire, e 2 sobe.
recolor 2 black | Eles trocam de cor.
recolor 1 red | Eles trocam de cor.
insert 3 3 parent=2 side=right color=red | 3 entra como vermelho.
recolor 1 black | Dois filhos vermelhos: o vermelho sobe um nível.
recolor 3 black | Dois filhos vermelhos: o vermelho sobe um nível.
recolor 2 red | Dois filhos vermelhos: o vermelho sobe um nível.
recolor 2 black | A raiz é sempre preta.
insert 4 4 parent=3 side=right color=red | 4 entra como vermelho.
rotate-left 3 | O vermelho está à direita: gire, e 4 sobe.
recolor 4 black | Eles trocam de cor.
recolor 3 red | Eles trocam de cor.
insert 5 5 parent=4 side=right color=red | 5 entra como vermelho.
recolor 3 black | Dois filhos vermelhos: o vermelho sobe um nível.
recolor 5 black | Dois filhos vermelhos: o vermelho sobe um nível.
recolor 4 red | Dois filhos vermelhos: o vermelho sobe um nível.
rotate-left 2 | O vermelho está à direita: gire, e 4 sobe.
recolor 4 black | Eles trocam de cor.
recolor 2 red | Eles trocam de cor.
```

Terminou com 3 níveis, e não 5.

### Por que 37 não é um problema

Com chaves em ordem, o `TreeMap` ficou longe do ideal de 20, mas dentro do limite de 40. O código acima, no mesmo teste, deu 20 com chaves em ordem e 28 com embaralhadas. Cada versão distribui a altura do seu jeito. O que todas garantem é o limite.

## Trade-offs

- **Se não precisa de ordem, use `HashMap`**: ler 1 milhão de chaves levou 27 ms com o `HashMap` e 391 ms com o `TreeMap`.
- **Comparada com a [AVL](avl-trees)**: a AVL é mais rígida e um pouco mais baixa. A rubro-negra aceita mais desequilíbrio, e mexe menos ao adicionar e remover.
- **Não serve para várias threads**: o `TreeMap` precisa de uma trava. O `ConcurrentSkipListMap` usa uma [skip list](skip-lists).
- **Não escreva a sua**: a remoção é bem mais complicada que a inserção. Estude a ideia, e use o `TreeMap`.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 13 "Red-Black Trees", Seções 13.1 e 13.3, pp. 331-334, 338-345 — book
- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 3.3 "Balanced Search Trees" (BSTs rubro-negras left-leaning), pp. 424-433 — book
- [TreeMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/TreeMap.html) — doc
