---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

There are 100 thousand computers. Cables connect them two by two. After each cable: are these two already connected, even if through others? Measured in Java 25, with 100 thousand random connections:

| How | Time |
|---|---|
| Each item stores the number of its group | 4,380 ms |
| Union-find | **1.4 ms** |

**Union-find** answers two questions: "are these two in the same group?" and "join the groups of these two". Nothing more. It is about 20 lines.

This lesson shows how it works, and the two ideas that make it so fast.

## Use Cases

- Discovering if a new connection closes a circle, as in the [minimum spanning tree](minimum-spanning-trees).
- Joining duplicated records: same email, or same phone, is the same person.
- Regions of the same color in an image.

## Deep Dive

### The obvious way

An array says the group of each item. To know if two are together, compare two numbers: instant. But, to join, you need to walk through **all** items and change those of one group. With 100 thousand joins, that is up to 10 billion steps.

### Each group is a tree

Instead of storing the group, each item stores **a parent**. Whoever is its own parent is the leader of the group.

```mermaid
graph BT
  B["1"] --> A["0 (leader)"]
  C["2"] --> A
  D["3"] --> C
  F["5"] --> E["4 (leader)"]
```

- **Find**: go up until the leader. Two items are together if they have the same leader.
- **Join**: one leader becomes the child of the other. A single change.

### Two ideas

This alone is not enough. If the joins arrive in a bad order, the tree becomes a line, and going up is slow: 100 thousand joins took **8,250 ms**, worse than the obvious way.

1. **The smaller goes under the larger.** An item only goes down one level when its group at least doubles. With 1 million items, this can happen at most 20 times.
2. **Shorten the path while walking.** While going up, make each item point to its grandparent. The next search is shorter.

```java
static class UnionFind {
    final int[] parent, size;
    int groups;

    UnionFind(int n) {
        parent = new int[n];
        size = new int[n];
        groups = n;
        for (int i = 0; i < n; i++) { parent[i] = i; size[i] = 1; }
    }

    int find(int x) {
        while (parent[x] != x) {
            parent[x] = parent[parent[x]];   // shorten the path while walking
            x = parent[x];
        }
        return x;
    }

    boolean union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return false;          // already in the same group
        if (size[ra] < size[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;                     // the smaller goes under the larger
        size[ra] += size[rb];
        groups--;
        return true;
    }
}
```

### How short the paths become

With 10 million items and 10 million random joins, everything took 440 ms. In the end:

- the average path had **1.2** steps;
- the longest one, **5**.

In theory, the cost per operation is not constant, but it grows so slowly that it does not pass 4 for any number that fits in a real computer.

### An example: does it close a circle?

Go through the connections. If `union(a, b)` returns `false`, the two were already connected, so this one closes a circle. It is the whole test that the minimum spanning tree needs.

And `groups` says how many separate parts there still are. When it reaches 1, everything is connected.

## Trade-offs

- **It does not separate**: you can join, but not undo. If connections can disappear, you need another structure, or to rebuild.
- **It says if there is a path, not which one**: for the path, use [breadth-first search](breadth-first-search).
- **If all the connections are already known**: a single search in the graph finds the groups. Union-find is better when they arrive little by little.
- **Items must be numbers from 0 to n - 1**: for names, use a `HashMap` that gives a number to each one.
- **Not for several threads**: even `find` changes the array.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 1.5 "Case Study: Union-Find", pp. 216-231 — doc
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 19 "Data Structures for Disjoint Sets", Sections 19.1-19.4, pp. 520-533 — doc
- [Princeton Algorithms, 4th Ed. — Union-Find (companion site, with UF.java source)](https://algs4.cs.princeton.edu/15uf/) — doc
- [Disjoint-set data structure — Wikipedia](https://en.wikipedia.org/wiki/Disjoint-set_data_structure) — doc
