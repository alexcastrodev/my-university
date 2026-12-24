---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

There are 1,000 houses in random places, in an area of 1 km by 1 km. You need to connect them all with cable. How much cable?

| How | Cable |
|---|---|
| All directly to the first house | 644 km |
| Each one to the next in the list | 521 km |
| Minimum spanning tree | **20.8 km** |

The **minimum spanning tree** connects everything for the lowest total cost. There were 499,500 possible cables, and it chose 999. The calculation took 61 ms in Java 25.

This lesson shows the idea behind it, and the two classic algorithms.

## Use Cases

- Networks of energy, water, or fiber.
- Grouping similar items: make the tree and cut the most expensive links.
- A quick approximation for more difficult route problems.

## Deep Dive

### Why a tree

If there is a circle, you can remove one link of it, and everything continues connected, for less. So the cheapest answer never has circles. Connecting n places without a circle uses exactly **n - 1** links.

### The rule that allows choosing without regret

Separate the places into two sides, in any way. Among all the links that cross from one side to the other, the **cheapest one** can be chosen without fear.

The reason: some link needs to cross. If you had used a more expensive one, exchanging it for the cheapest would still connect everything, and would cost less.

It is rare for "always take the cheapest" to give the best answer. Here it does, and this rule is the proof.

### Kruskal: from the cheapest cable to the most expensive

Sort all the cables. Take one at a time. If it connects two parts that were still separate, choose it. If not, it would close a circle: skip it.

To know if they are separate, use [union-find](union-find-disjoint-sets):

```java
record Cable(int a, int b, int cost) {}

static List<Cable> kruskal(int places, List<Cable> cables) {
    var sorted = new ArrayList<>(cables);
    sorted.sort(Comparator.comparingInt(Cable::cost));
    var groups = new UnionFind(places);
    var chosen = new ArrayList<Cable>();
    for (Cable c : sorted)
        if (groups.union(c.a(), c.b())) chosen.add(c);   // false: it would close a circle
    return chosen;   // places - 1 cables, if everything can be connected
}
```

```viz
type: graph
node A A 0 1
node C C 1 0
node B B 1 2
node D D 2 1
node E E 3 1
edge A B
edge A C
edge B C
edge B D
edge C D
edge C E
edge D E
---
traverse B C | B-C costs 1: choose it. Total 1.
traverse A C | A-C costs 2: choose it. Total 3.
traverse D E | D-E costs 3: choose it. Total 6.
mark A | A-B costs 4, but the two are already connected: skip it.
traverse B D | B-D costs 5: choose it. Total 11.
mark C | C-D costs 8, but the two are already connected: skip it.
mark C | C-E costs 9, but the two are already connected: skip it.
```

### Prim: growing from one place

Start at any place. At each step, choose the cheapest link that goes from **inside to outside**. A [heap](binary-heaps-and-heapsort) says which one it is.

```java
record Edge(int to, int cost) {}

static long prim(List<List<Edge>> graph) {   // the total cost
    var inside = new boolean[graph.size()];
    var queue = new PriorityQueue<Edge>(Comparator.comparingInt(Edge::cost));
    queue.add(new Edge(0, 0));
    long total = 0;
    while (!queue.isEmpty()) {
        Edge e = queue.remove();
        if (inside[e.to()]) continue;        // it was reached by a cheaper one
        inside[e.to()] = true;
        total += e.cost();
        for (Edge next : graph.get(e.to())) if (!inside[next.to()]) queue.add(next);
    }
    return total;
}
```

### Which one is faster

| Graph | Kruskal | Prim, with a heap |
|---|---|---|
| 1,000 places, all connected to all | 61 ms | 161 ms |
| 200 thousand places, 800 thousand links | 80 ms | 366 ms |

In these tests, Kruskal won both. Books often recommend Prim when everything is connected to everything, but in a version with an array instead of the heap. I did not measure that one. If your data is already a list of links, start with Kruskal.

## Trade-offs

- **It is not the shortest path**: between two houses, the path through the tree can be long. For that, use [Dijkstra](dijkstra-shortest-paths).
- **One failure separates the network**: a tree has no spare path. Real networks pay for some extra links.
- **It may not exist**: if there is no way to connect everything, Kruskal gives fewer than n - 1 links. Check this.
- **Ties**: there may be several answers with the same cost. Negative costs also work.
- **Creating new points**: a meeting point between the houses could save even more. This is another problem, much harder.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.3 "Minimum Spanning Trees," pp. 604-629 — doc
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 21 "Minimum Spanning Trees," pp. 585-601 — doc
