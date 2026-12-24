---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

How many levels does a tree with 1 million keys have? Each search goes down one level at a time, so this is the cost. Measured in Java 25:

| Keys arrive | Ideal | `TreeMap` | [Simple tree](binary-search-trees) |
|---|---|---|---|
| Shuffled | 20 | 24 | 49 to 53 |
| In order | 20 | **37** | 1,000,000 |

The 1,000,000 is calculated: each new key would hang below the previous one.

`TreeMap` is a **red-black tree**. It is a search tree that paints each node red or black, and rearranges itself when the colors break a rule. The rules guarantee that the height never passes about 2 × log₂ n. For 1 million, it is 40.

This lesson shows the rules, the rotation that fixes the tree, and the code.

## Use Cases

- Understanding `TreeMap` and `TreeSet`, and when to choose them.
- Keeping keys in order with a guarantee of time, no matter how they arrive.
- Understanding the balance of [B-trees](b-trees-disk-based-search), used in databases: the idea is the same.

## Deep Dive

### The rules

1. Each node is red or black.
2. The root is black.
3. A red node does not have a red child.
4. From the root to any empty place, the number of **black** nodes is the same.

Rule 4 says that, counting only the black ones, the tree is perfectly even. Rule 3 says that the reds never come two in a row. So the longest path, alternating black and red, has at most **twice** the length of the shortest one, which has only blacks.

### Rotation

A rotation exchanges a parent and a child, without breaking the order of the keys:

```mermaid
graph LR
  subgraph B["Before"]
    X["2"] --> A1["1"]
    X --> Y["4"]
    Y --> B1["3"]
    Y --> C1["5"]
  end
  subgraph D["After"]
    Y2["4"] --> X2["2"]
    Y2 --> C2["5"]
    X2 --> A2["1"]
    X2 --> B2["3"]
  end
  B --> D
```

The 4 went up and the 2 went down. The 3, which was between them, changed parents. It is still true that the left is smaller and the right is larger. Only 3 links change, no matter the size of the tree.

### The code

The version in the JDK has many cases. This one, by Robert Sedgewick, adds a rule: **red only on the left**. With it, 3 checks are enough:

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

A new node enters as red because this does not change the count of blacks. At most, it creates two reds in a row, and this is fixed on the way back up.

### Watch it

The keys 1 to 5, in order, which would be the worst case in a simple tree:

```viz
type: tree
insert 1 1 color=red | 1 enters as red.
recolor 1 black | The root is always black.
insert 2 2 parent=1 side=right color=red | 2 enters as red.
rotate-left 1 | The red one is on the right: rotate, and 2 goes up.
recolor 2 black | They exchange colors.
recolor 1 red | They exchange colors.
insert 3 3 parent=2 side=right color=red | 3 enters as red.
recolor 1 black | Two red children: the red goes up one level.
recolor 3 black | Two red children: the red goes up one level.
recolor 2 red | Two red children: the red goes up one level.
recolor 2 black | The root is always black.
insert 4 4 parent=3 side=right color=red | 4 enters as red.
rotate-left 3 | The red one is on the right: rotate, and 4 goes up.
recolor 4 black | They exchange colors.
recolor 3 red | They exchange colors.
insert 5 5 parent=4 side=right color=red | 5 enters as red.
recolor 3 black | Two red children: the red goes up one level.
recolor 5 black | Two red children: the red goes up one level.
recolor 4 red | Two red children: the red goes up one level.
rotate-left 2 | The red one is on the right: rotate, and 4 goes up.
recolor 4 black | They exchange colors.
recolor 2 red | They exchange colors.
```

It ended with 3 levels, and not 5.

### Why 37 is not a problem

With keys in order, `TreeMap` was far from the ideal of 20, but within the limit of 40. The code above, in the same test, gave 20 with keys in order and 28 with shuffled ones. Each version distributes the height in its own way. What they all guarantee is the limit.

## Trade-offs

- **If you do not need order, use `HashMap`**: reading 1 million keys took 27 ms with `HashMap` and 391 ms with `TreeMap`.
- **Compared with [AVL](avl-trees)**: AVL is more strict and a little lower. Red-black accepts more imbalance, and moves less when adding and removing.
- **Not for several threads**: `TreeMap` needs a lock. `ConcurrentSkipListMap` uses a [skip list](skip-lists).
- **Do not write your own**: removal is much more complicated than insertion. Study the idea, and use `TreeMap`.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 13 "Red-Black Trees", Sections 13.1 and 13.3, pp. 331-334, 338-345 — book
- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 3.3 "Balanced Search Trees" (left-leaning red-black BSTs), pp. 424-433 — book
- [TreeMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/TreeMap.html) — doc
