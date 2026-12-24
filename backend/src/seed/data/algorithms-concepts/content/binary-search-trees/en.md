---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The same 100 thousand keys, in the same tree. Only the order in which they arrive changes. Measured in Java 25:

| Keys arrive | Simple tree | `TreeSet` |
|---|---|---|
| Shuffled | 42 ms | 65 ms |
| In order | **12,966 ms** | 13 ms |

A **binary search tree** keeps the keys in order and lets you find, add and remove them quickly. But only while it is not too tall. With keys in order, each new one hangs below the previous one, and the tree becomes a line.

This lesson shows how it works, how to remove a key, and what `TreeSet` does differently.

## Use Cases

- A set or map that you need to read in order, or by range: "orders from day 5 to day 10".
- Finding the nearest key: the first one after 3 p.m.
- Understanding `TreeMap`, and the indexes of databases, which use a similar idea with many keys per node.

## Deep Dive

### A single rule

For each node, everything on the **left** is smaller, and everything on the **right** is larger. It applies to the whole side, not only to the direct child.

```viz
type: tree
insert 6 6 | The first key is the root.
insert 3 3 parent=6 side=left | 3 is smaller than 6.
insert 8 8 parent=6 side=right | 8 is larger than 6.
insert 1 1 parent=3 side=left | 1 is smaller than 6, 1 is smaller than 3.
insert 4 4 parent=3 side=right | 4 is smaller than 6, 4 is larger than 3.
insert 9 9 parent=8 side=right | 9 is larger than 6, 9 is larger than 8.
```

To read in order, visit the left side, then the node, then the right side. Here: 1, 3, 4, 6, 8, 9.

### Find and add

At each node, compare and choose a side. If you reach an empty place, the key does not exist, and that is exactly the place where it should enter.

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

Each comparison discards a whole side, as in [binary search](binary-search). The difference is that adding here does not push the other items.

### The height decides everything

Finding a key costs at most the **height** of the tree: the number of levels.

| Keys | Smallest possible height | Arriving shuffled | Arriving in order |
|---|---|---|---|
| 1,000 | 10 | 20 to 26 | 1,000 |
| 100,000 | 17 | 38 to 44 | **100,000** |
| 1,000,000 | 20 | 49 to 53 | not measured |

With shuffled keys, the height is between 2 and 3 times the ideal one, and nothing needs to be done. With keys in order, there is one level per key. And data in order is common: dates, sequential ids, a file that was already sorted.

### Remove

There are three cases:

- **No child**: remove the node.
- **One child**: the child goes up to its place.
- **Two children**: copy to the node the next key in order, which is the smallest on the right side. Then remove that one, which has at most one child.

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

### What TreeMap does

`TreeMap` and `TreeSet` are [red-black trees](red-black-trees). They follow the same rule, and also rearrange the nodes when one side grows too much. The height never passes about 2 × log n. That is why the keys in order took 13 ms, and not 13 seconds.

## Trade-offs

- **In real code, use `TreeMap`**: the simple tree is for learning, or for when you control the order of arrival.
- **If you do not need order, use `HashMap`**: with the same shuffled keys, `HashSet` took 8 ms, and `TreeSet`, 65 ms. See [hash tables](hash-tables-chaining-and-open-addressing).
- **Recursion and height**: in the tree with 100 thousand levels, a recursive method ended with `StackOverflowError`. The `remove` above is recursive, and has this risk.
- **An array in order**: if the data never changes, an array with binary search uses less memory and is simpler.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 3.2 "Binary Search Trees", pp. 396-423 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 12 "Binary Search Trees", pp. 312-330 — book
- [Princeton Algorithms, 4th Ed. — Binary Search Trees (companion site)](https://algs4.cs.princeton.edu/32bst/) — doc
- [TreeMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/TreeMap.html) — doc
