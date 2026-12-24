---
version: 1.1
updatedAt: 2026-12-24
title: "AVL Trees: Árvores de Busca Balanceadas por Altura via Rotação"
description: "Uma árvore que nunca deixa um lado ficar mais de 1 nível mais alto que o outro. Com 1 milhão de chaves em ordem, ela tem 20 níveis, e o TreeMap, 37. Como medir o desequilíbrio, as quatro rotações, e quanto isso custa."
---
## Objetivo

Uma **árvore AVL** segue uma regra simples: em cada nó, os dois lados diferem em no máximo **1 nível**. Se passar disso, ela gira. Com 1 milhão de chaves, no Java 25:

| As chaves chegam | Ideal | AVL | `TreeMap` (rubro-negra) |
|---|---|---|---|
| Embaralhadas | 20 | 24 | 24 |
| Em ordem | 20 | **20** | 37 |

Foi a primeira árvore a se equilibrar sozinha, em 1962. O nome vem dos autores, Adelson-Velsky e Landis.

Esta lição mostra como ela mede o desequilíbrio, como conserta, e quando a diferença importa.

## Casos de Uso

- Dados que são lidos muito mais do que mudam.
- Aprender equilíbrio: a regra é mais fácil que as cores da [árvore rubro-negra](red-black-trees).

## Aprofundamento

### Medir

Cada nó guarda sua **altura**: 1 para um nó sem filhos, e 1 mais a do filho mais alto para os outros. O desequilíbrio é a altura da esquerda menos a da direita:

- de -1 a 1: está tudo bem;
- 2: a esquerda está alta demais;
- -2: a direita está alta demais.

### Consertar

São quatro casos. Em dois deles, a parte alta está em **linha reta**, e basta uma rotação. Nos outros dois, há uma **quina**, e são precisas duas.

| Onde está a parte alta | O que fazer |
|---|---|
| Esquerda, depois esquerda | Gire o nó para a direita |
| Direita, depois direita | Gire o nó para a esquerda |
| Esquerda, depois direita | Gire o filho para a esquerda, depois o nó para a direita |
| Direita, depois esquerda | Gire o filho para a direita, depois o nó para a esquerda |

A primeira rotação da quina só a transforma em uma linha reta.

### Veja acontecer

Adicione 30, 20, 10, 40 e 35. Os três primeiros fazem uma linha, e os dois últimos fazem uma quina:

```viz
type: tree
insert 30 30 | 30 entra.
insert 20 20 parent=30 side=left | 20 entra.
insert 10 10 parent=20 side=left | 10 entra.
rotate-right 30 | 30 tem 2 níveis à esquerda e nenhum à direita: gire.
insert 40 40 parent=30 side=right | 40 entra.
insert 35 35 parent=40 side=left | 35 entra.
rotate-right 40 | Há uma quina: endireite primeiro.
rotate-left 30 | Agora 30 tem 2 níveis à direita e nenhum à esquerda: gire.
```

### O código

```java
static class Avl {
    static class Node {
        int key, height = 1;
        Node left, right;
        Node(int key) { this.key = key; }
    }
    Node root;

    void add(int key) { root = add(root, key); }

    static int height(Node n) { return n == null ? 0 : n.height; }
    static void update(Node n) { n.height = 1 + Math.max(height(n.left), height(n.right)); }

    static Node add(Node n, int key) {
        if (n == null) return new Node(key);
        if (key < n.key) n.left = add(n.left, key);
        else if (key > n.key) n.right = add(n.right, key);
        return balance(n);
    }

    static Node balance(Node n) {
        update(n);
        int diff = height(n.left) - height(n.right);
        if (diff > 1) {         // the left side is too tall
            if (height(n.left.left) < height(n.left.right)) n.left = rotateLeft(n.left);
            return rotateRight(n);
        }
        if (diff < -1) {        // the right side is too tall
            if (height(n.right.right) < height(n.right.left)) n.right = rotateRight(n.right);
            return rotateLeft(n);
        }
        return n;
    }

    static Node rotateRight(Node n) {
        Node up = n.left;
        n.left = up.right;
        up.right = n;
        update(n);
        update(up);
        return up;
    }

    static Node rotateLeft(Node n) {
        Node up = n.right;
        n.right = up.left;
        up.left = n;
        update(n);
        update(up);
        return up;
    }
}
```

A inserção é a de uma [árvore simples](binary-search-trees). A única novidade é o `balance(n)` no caminho de volta. Os quatro casos estão dentro dele.

### Por que o limite é tão baixo

Pense na árvore com **menos** nós para uma certa altura. Um lado tem altura h - 1, e o outro, h - 2, porque a regra permite diferença de 1. Então `N(h) = N(h-1) + N(h-2) + 1`. Cresce como Fibonacci, muito rápido. No fim, a altura é no máximo cerca de **1,44 × log₂ n**, contra 2 × log₂ n na rubro-negra.

Para 1 milhão de chaves, os limites são 29 e 40 níveis.

### Remover custa mais

Ao adicionar, um conserto (uma ou duas rotações) basta, e o resto da árvore fica bem. Ao remover, o lado fica mais baixo, e isso pode desequilibrar o pai, e depois o pai dele. No pior caso, há uma rotação em cada nível, até a raiz.

## Trade-offs

- **Mais baixa, mas mexe mais**: com chaves embaralhadas, a altura foi igual à do `TreeMap`, então o ganho de leitura é pequeno no caso mais comum.
- **Não está no JDK**: o Java usa a rubro-negra. A não ser que você meça um ganho real, use o `TreeMap`.
- **Memória**: uma altura por nó. A rubro-negra precisa só de 1 bit de cor.
- **Em disco**: nenhuma das duas. Cada nível seria uma leitura. As [árvores B](b-trees-disk-based-search) põem centenas de chaves em cada nó.

## Documentation Links

- [AVL tree — Wikipedia](https://en.wikipedia.org/wiki/AVL_tree) — doc
