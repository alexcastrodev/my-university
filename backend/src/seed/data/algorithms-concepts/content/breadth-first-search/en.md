---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

What is the path with the **fewest steps** between two places? Breadth-first search (**BFS**) answers by going outwards in circles: first everything 1 step away, then everything 2 steps away, and so on. When it reaches the destination, there was no shorter path.

In a grid of 1,000 by 1,000 places, it calculated the distance to all of them in 65 ms, in Java 25.

But one line in the wrong place ruins everything. In a small grid, 12 by 12:

| When you mark as visited | Items that entered the queue |
|---|---|
| When it **enters** the queue | 143 |
| When it leaves the queue | **2,704,154** |

This lesson shows how it works, how to recover the path, and why this happens.

## Use Cases

- The fewest connections between two people, or between two airports.
- The way out of a maze, or the movement of a piece in a game.
- Following links, starting with the closest ones.

## Deep Dive

### A queue and nothing else

Whoever enters first leaves first. This is enough to visit by distance: those at distance 2 only enter after all those at distance 1.

```java
static int[] distances(List<List<Integer>> graph, int start) {
    int[] distance = new int[graph.size()];
    Arrays.fill(distance, -1);          // -1: not reached yet
    var queue = new ArrayDeque<Integer>();
    distance[start] = 0;
    queue.add(start);
    while (!queue.isEmpty()) {
        int now = queue.remove();
        for (int next : graph.get(now))
            if (distance[next] == -1) {
                distance[next] = distance[now] + 1;   // mark when it ENTERS the queue
                queue.add(next);
            }
    }
    return distance;
}
```

`graph.get(3)` is the list of the neighbors of place 3.

### Watch it

```viz
type: graph
node A A 0 1
node B B 1 0
node C C 1 2
node D D 2 1
node E E 3 0
node F F 3 2
edge A B
edge A C
edge B D
edge C D
edge B E
edge D F
edge E F
---
visit A | A leaves the queue, at distance 0.
traverse A B | B is new: distance 1, and it enters the queue.
traverse A C | C is new: distance 1, and it enters the queue.
visit B | B leaves the queue, at distance 1.
traverse B D | D is new: distance 2, and it enters the queue.
traverse B E | E is new: distance 2, and it enters the queue.
visit C | C leaves the queue, at distance 1.
visit D | D leaves the queue, at distance 2.
traverse D F | F is new: distance 3, and it enters the queue.
visit E | E leaves the queue, at distance 2.
visit F | F leaves the queue, at distance 3.
```

D has two paths of the same size, through B and through C. The first to arrive wins, and the other one finds D already marked.

### The line in the wrong place

If you only mark when the item **leaves** the queue, it enters again each time a neighbor sees it. And each copy puts new copies. In a grid, the number of copies is the number of different paths, and this explodes.

The result would still be correct. The program is just much slower, and one day the memory ends. In a test with 10 places nobody notices.

### Recover the path

Store **where each one came from**. At the end, walk backwards from the destination:

```java
static List<Integer> shortestPath(List<List<Integer>> graph, int start, int end) {
    int[] from = new int[graph.size()];
    Arrays.fill(from, -1);
    from[start] = start;
    var queue = new ArrayDeque<Integer>(List.of(start));
    while (!queue.isEmpty() && from[end] == -1) {
        int now = queue.remove();
        for (int next : graph.get(now))
            if (from[next] == -1) { from[next] = now; queue.add(next); }
    }
    if (from[end] == -1) return List.of();   // there is no path
    var path = new ArrayList<Integer>();
    for (int n = end; n != start; n = from[n]) path.add(n);
    path.add(start);
    return path.reversed();
}
```

It also stops as soon as it reaches the destination.

### Compared with depth

[Depth-first search](depth-first-search) also reaches everything, but it does not find the shortest path. In the same grid of 1 million, it reached the neighbor next door after **999,999 steps**. BFS, after 1.

## Trade-offs

- **All steps must cost the same**: with roads of different lengths, fewer steps is not less distance. Use [Dijkstra](dijkstra-shortest-paths).
- **Memory**: the queue holds a whole circle at a time. In a network where each person knows 100, the third circle can already have 1 million.
- **One destination only**: searching from both ends at the same time, until they meet, visits far fewer places.
- **From several starting points**: put them all in the queue at the start, with distance 0. It gives the distance to the nearest one.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.1 "Undirected Graphs", "Breadth-first search", pp. 538-541 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 20 "Elementary Graph Algorithms", Section 20.2, pp. 554-561 — book
- [Princeton Algorithms, 4th Ed. — Undirected Graphs (companion site)](https://algs4.cs.princeton.edu/41graph/) — doc
