---
version: 1.1
updatedAt: 2026-12-24
title: "Árvores Binárias de Busca"
description: "Inserir 100 mil chaves aleatórias em uma árvore simples levou 42 ms. As mesmas chaves, em ordem, 13 segundos. Como funciona uma árvore de busca, como remover uma chave, e por que o TreeMap não tem esse problema."
---
## Objetivo

As mesmas 100 mil chaves, na mesma árvore. Só muda a ordem em que elas chegam. Medido no Java 25:

| As chaves chegam | Árvore simples | `TreeSet` |
|---|---|---|
| Embaralhadas | 42 ms | 65 ms |
| Em ordem | **12.966 ms** | 13 ms |

Uma **árvore binária de busca** guarda as chaves em ordem e permite achar, adicionar e remover rápido. Mas só enquanto não fica alta demais. Com chaves em ordem, cada nova fica pendurada abaixo da anterior, e a árvore vira uma linha.

Esta lição mostra como ela funciona, como remover uma chave, e o que o `TreeSet` faz de diferente.

## Casos de Uso

- Um conjunto ou mapa que você precisa ler em ordem, ou por faixa: "pedidos do dia 5 ao dia 10".
- Achar a chave mais próxima: a primeira depois das 15h.
- Entender o `TreeMap`, e os índices de bancos de dados, que usam uma ideia parecida com muitas chaves por nó.

## Aprofundamento

### Uma única regra

Para cada nó, tudo à **esquerda** é menor, e tudo à **direita** é maior. Vale para o lado inteiro, e não só para o filho direto.

```viz
type: tree
insert 6 6 | A primeira chave é a raiz.
insert 3 3 parent=6 side=left | 3 é menor que 6.
insert 8 8 parent=6 side=right | 8 é maior que 6.
insert 1 1 parent=3 side=left | 1 é menor que 6, 1 é menor que 3.
insert 4 4 parent=3 side=right | 4 é menor que 6, 4 é maior que 3.
insert 9 9 parent=8 side=right | 9 é maior que 6, 9 é maior que 8.
```

Para ler em ordem, visite o lado esquerdo, depois o nó, depois o lado direito. Aqui: 1, 3, 4, 6, 8, 9.

### Achar e adicionar

Em cada nó, compare e escolha um lado. Se chegar a um lugar vazio, a chave não existe, e é exatamente ali que ela deve entrar.

```java
static class Bst {
    static class Node {
        int key;
        Node left, right;
        Node(int key) { this.key = key; }
    }
    Node root;

    boolean contains(int key) {
        Node n = root;
        while (n != null && n.key != key) n = key < n.key ? n.left : n.right;
        return n != null;
    }

    boolean add(int key) {
        if (root == null) { root = new Node(key); return true; }
        Node n = root;
        while (n.key != key) {
            Node next = key < n.key ? n.left : n.right;
            if (next == null) {
                if (key < n.key) n.left = new Node(key); else n.right = new Node(key);
                return true;
            }
            n = next;
        }
        return false;   // it was already there
    }
}
```

Cada comparação descarta um lado inteiro, como na [busca binária](binary-search). A diferença é que adicionar aqui não empurra os outros itens.

### A altura decide tudo

Achar uma chave custa no máximo a **altura** da árvore: o número de níveis.

| Chaves | Menor altura possível | Chegando embaralhadas | Chegando em ordem |
|---|---|---|---|
| 1.000 | 10 | 20 a 26 | 1.000 |
| 100.000 | 17 | 38 a 44 | **100.000** |
| 1.000.000 | 20 | 49 a 53 | não medido |

Com chaves embaralhadas, a altura fica entre 2 e 3 vezes a ideal, e nada precisa ser feito. Com chaves em ordem, há um nível por chave. E dados em ordem são comuns: datas, ids sequenciais, um arquivo que já estava ordenado.

### Remover

São três casos:

- **Nenhum filho**: remova o nó.
- **Um filho**: o filho sobe para o lugar dele.
- **Dois filhos**: copie para o nó a próxima chave em ordem, que é a menor do lado direito. Depois remova aquela, que tem no máximo um filho.

```java
static Bst.Node remove(Bst.Node n, int key) {   // use: tree.root = remove(tree.root, key)
    if (n == null) return null;
    if (key < n.key) n.left = remove(n.left, key);
    else if (key > n.key) n.right = remove(n.right, key);
    else {
        if (n.left == null) return n.right;    // no child, or only the right one
        if (n.right == null) return n.left;
        Bst.Node next = n.right;               // two children: the next key in order
        while (next.left != null) next = next.left;
        n.key = next.key;
        n.right = remove(n.right, next.key);
    }
    return n;
}
```

### O que o TreeMap faz

`TreeMap` e `TreeSet` são [árvores rubro-negras](red-black-trees). Elas seguem a mesma regra, e também rearrumam os nós quando um lado cresce demais. A altura nunca passa de cerca de 2 × log n. Por isso as chaves em ordem levaram 13 ms, e não 13 segundos.

## Trade-offs

- **Em código real, use `TreeMap`**: a árvore simples serve para aprender, ou para quando você controla a ordem de chegada.
- **Se não precisa de ordem, use `HashMap`**: com as mesmas chaves embaralhadas, o `HashSet` levou 8 ms, e o `TreeSet`, 65 ms. Veja [tabelas hash](hash-tables-chaining-and-open-addressing).
- **Recursão e altura**: na árvore com 100 mil níveis, um método recursivo terminou com `StackOverflowError`. O `remove` acima é recursivo, e tem esse risco.
- **Um array em ordem**: se os dados nunca mudam, um array com busca binária usa menos memória e é mais simples.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 3.2 "Binary Search Trees", pp. 396-423 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 12 "Binary Search Trees", pp. 312-330 — book
- [Princeton Algorithms, 4th Ed. — Binary Search Trees (companion site)](https://algs4.cs.princeton.edu/32bst/) — doc
- [TreeMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/TreeMap.html) — doc
