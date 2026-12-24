---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

An **AVL tree** follows a simple rule: in each node, the two sides differ by at most **1 level**. If they pass that, it rotates. With 1 million keys, in Java 25:

| Keys arrive | Ideal | AVL | `TreeMap` (red-black) |
|---|---|---|---|
| Shuffled | 20 | 24 | 24 |
| In order | 20 | **20** | 37 |

It was the first tree to balance itself, in 1962. The name comes from its authors, Adelson-Velsky and Landis.

This lesson shows how it measures the imbalance, how it fixes it, and when the difference matters.

## Use Cases

- Data that is read much more than it is changed.
- Learning balance: the rule is easier than the colors of the [red-black tree](red-black-trees).

## Deep Dive

### Measure

Each node stores its **height**: 1 for a node without children, and 1 plus the tallest child for the others. The imbalance is the height of the left minus the height of the right:

- from -1 to 1: everything is fine;
- 2: the left is too tall;
- -2: the right is too tall.

### Fix

There are four cases. In two of them, the tall part is in a **straight line**, and one rotation is enough. In the other two, there is a **corner**, and it needs two.

| Where the tall part is | What to do |
|---|---|
| Left, then left | Rotate the node to the right |
| Right, then right | Rotate the node to the left |
| Left, then right | Rotate the child to the left, then the node to the right |
| Right, then left | Rotate the child to the right, then the node to the left |

The first rotation of the corner only turns it into a straight line.

### Watch it

Add 30, 20, 10, 40 and 35. The first three make a line, and the last two make a corner:

```viz
type: tree
insert 30 30 | 30 enters.
insert 20 20 parent=30 side=left | 20 enters.
insert 10 10 parent=20 side=left | 10 enters.
rotate-right 30 | 30 has 2 levels on the left and none on the right: rotate.
insert 40 40 parent=30 side=right | 40 enters.
insert 35 35 parent=40 side=left | 35 enters.
rotate-right 40 | There is a corner: straighten it first.
rotate-left 30 | Now 30 has 2 levels on the right and none on the left: rotate.
```

### The code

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

The insertion is that of a [simple tree](binary-search-trees). The only new thing is `balance(n)` on the way back up. The four cases are inside it.

### Why the limit is so low

Think of the tree with the **fewest** nodes for a certain height. One side has height h - 1, and the other, h - 2, because the rule allows a difference of 1. So `N(h) = N(h-1) + N(h-2) + 1`. It grows like Fibonacci, very fast. In the end, the height is at most about **1.44 × log₂ n**, against 2 × log₂ n in the red-black tree.

For 1 million keys, the limits are 29 and 40 levels.

### Removing costs more

When adding, one fix (one or two rotations) is enough, and the rest of the tree is fine. When removing, the side becomes shorter, and this can unbalance the parent, and then its parent. In the worst case, there is a rotation at each level, up to the root.

## Trade-offs

- **Lower, but it moves more**: with shuffled keys, the height was the same as `TreeMap`, so the reading gain is small in the most common case.
- **It is not in the JDK**: Java uses red-black. Unless you measure a real gain, use `TreeMap`.
- **Memory**: one height per node. Red-black needs only 1 bit of color.
- **On disk**: neither one. Each level would be a read. [B-trees](b-trees-disk-based-search) put hundreds of keys in each node.

## Documentation Links

- [AVL tree — Wikipedia](https://en.wikipedia.org/wiki/AVL_tree) — doc
