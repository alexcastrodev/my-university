---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

In a graph with direction, being able to go does not mean being able to come back. A **strongly connected component** is a group in which everyone reaches everyone, there and back.

I created 1 million places and drew random links. In Java 25:

| Links | Largest group | Time to find all of them |
|---|---|---|
| 500 thousand | 2 | 154 ms |
| 1 million | 357 | 301 ms |
| 2 million | **635,746** | 676 ms |
| 4 million | 960,925 | 1,161 ms |

Between 1 and 2 million, a giant group appears all at once. It is what happens with dependencies in a system that grows without care: one day, everything depends on everything.

This lesson shows how to find the groups in linear time, with two searches.

## Use Cases

- Finding which modules depend on each other in a circle, and must be separated or joined.
- Seeing which services fall together if one falls.
- Simplifying a graph before using another algorithm.

## Deep Dive

### What a group is

```mermaid
graph LR
  subgraph G1["Group 1"]
    A --> B --> C --> A
  end
  subgraph G2["Group 2"]
    D --> E --> D
  end
  G3["F (alone)"]
  C --> D
  E --> G3
```

From A you reach D, but from D you do not come back. So they are in different groups. F is a group of one.

If you look at each group as a single point, **no cycle is left**. If there were a cycle between two groups, everyone would reach everyone, and they would be a single group.

### The obvious way

Search from each place, and compare who reaches whom. With 4 thousand places it took 284 ms. The algorithm below took 0.5 ms. Doubling the places, the obvious way took 4 times longer.

### Two searches

It is the algorithm of Kosaraju:

1. Do a [depth-first search](depth-first-search), and write down the places in the order in which they **finish**.
2. Invert all the links.
3. Go through the list from the last to the first. From each one not yet painted, search in the inverted graph. Everything it reaches is a group.

```java
static int[] groups(List<List<Integer>> graph) {
    int n = graph.size();
    var reversed = new ArrayList<List<Integer>>();
    for (int i = 0; i < n; i++) reversed.add(new ArrayList<>());
    for (int a = 0; a < n; a++) for (int b : graph.get(a)) reversed.get(b).add(a);

    var seen = new boolean[n];
    var finished = new ArrayList<Integer>();
    for (int i = 0; i < n; i++) if (!seen[i]) finish(graph, i, seen, finished);

    int[] group = new int[n];
    Arrays.fill(group, -1);
    int count = 0;
    for (int i : finished.reversed())        // from the last to finish to the first
        if (group[i] == -1) paint(reversed, i, group, count++);
    return group;
}

static void finish(List<List<Integer>> graph, int now, boolean[] seen, List<Integer> finished) {
    seen[now] = true;
    for (int next : graph.get(now)) if (!seen[next]) finish(graph, next, seen, finished);
    finished.add(now);
}

static void paint(List<List<Integer>> graph, int now, int[] group, int number) {
    group[now] = number;
    for (int next : graph.get(now)) if (group[next] == -1) paint(graph, next, group, number);
}
```

### Why it works

The last one to finish is in a group that no other group reaches. In the drawing, it is group 1.

Inverting the links does not change the groups: if there was a way there and back, there still is. But the arrows **between** groups change direction. Group 1 pointed to group 2, and now it is the opposite. So, starting from group 1, the search cannot leave it. It paints exactly the group, and stops.

Then comes the next one in the list, and the groups already painted work as a wall.

### How to use the answer

- **Two modules with the same number**: they depend on each other in a circle.
- **All groups with 1 item**: there is no cycle. You can use the [topological sort](topological-sort).
- **With this code, the numbers of the groups are already in order**: group 0 comes before the ones it points to.

## Trade-offs

- **Recursion**: with 1 million places, I needed to give the thread a very large stack. In real code, use the version with its own stack.
- **Tarjan's algorithm**: it does everything in a single search, without inverting the graph. It is faster and uses less memory, but is harder to understand.
- **Only for links with direction**: without direction, going is the same as coming back. A simple search or [union-find](union-find-disjoint-sets) is enough.
- **It says who is in the circle, not which link to remove**: this choice depends on the project.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.2 "Directed Graphs", "Strong components" (Kosaraju's algorithm), pp. 586-591 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 20.5 "Strongly connected components", pp. 577-580 — book
- [Princeton Algorithms, 4th Ed. — KosarajuSCC.java (companion site)](https://algs4.cs.princeton.edu/42digraph/KosarajuSharirSCC.java.html) — doc
