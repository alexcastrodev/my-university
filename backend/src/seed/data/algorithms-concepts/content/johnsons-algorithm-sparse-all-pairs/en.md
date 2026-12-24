---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You want the distance between all the pairs. There are few roads per place, and some costs are negative. Running [Dijkstra](dijkstra-shortest-paths) from each place would be fast, but it does not accept negative costs.

**Johnson's algorithm** changes the costs so that none is negative, without changing which path is the best. Measured in Java 25:

| Places | Roads per place | [Floyd-Warshall](floyd-warshall-all-pairs-shortest-paths) | Johnson |
|---|---|---|---|
| 500 | 5 | 29 ms | 31 ms |
| 1,000 | 5 | 222 ms | 149 ms |
| 2,000 | 5 | 1,837 ms | **584 ms** |
| 1,000 | 500 | **383 ms** | 1,934 ms |

It wins with many places and few roads. With many roads, it loses badly.

## Use Cases

- Distances between all the pairs in a large graph with few roads and negative costs.
- Learning the trick of adjusting costs, which also appears in flow problems.

## Deep Dive

### The idea that does not work

If the smallest cost is -3, why not add 3 to all the roads? Because a path with 5 roads would gain 15, and one with 1 road, only 3. The best path would change.

### The idea that works

Give each place a **height** `h`. The new cost of a road from `a` to `b` is:

`cost + h(a) - h(b)`

In a path that goes through several places, the heights in the middle cancel out: each one is subtracted when arriving and added when leaving. Only the ends are left:

`new cost of the path = cost of the path + h(start) - h(end)`

All the paths between the same two places change by the **same** amount. So the best one continues to be the best.

### Example

Two paths from A to C. The heights are A = 0, B = -4, C = -2:

| Road | Cost | New cost |
|---|---|---|
| A to C | 8 | 8 + 0 - (-2) = 10 |
| A to B | -4 | -4 + 0 - (-4) = 0 |
| B to C | 2 | 2 + (-4) - (-2) = 0 |

Before: direct 8, and through B, -2. After: 10 and 0. The difference is still 10, and nothing is negative.

### Where the heights come from

Create an extra place, with a road of cost 0 to all the others. Run [Bellman-Ford](bellman-ford-shortest-paths) from it. The distance to each place is its height.

Why does this leave no negative cost? The distance to `b` is never greater than the distance to `a` plus the road: `h(b) ≤ h(a) + cost`. Moving `h(b)` to the other side, `cost + h(a) - h(b)` is never less than 0.

### The code

It uses the `bellmanFord` and `dijkstra` methods of the previous lessons, with the cost of `Edge` as a `long`:

```java
static long[][] johnson(int places, List<Road> roads) {
    var withZero = new ArrayList<>(roads);
    for (int i = 0; i < places; i++) withZero.add(new Road(places, i, 0));   // an extra place
    long[] h = bellmanFord(places + 1, withZero, places);

    var graph = new ArrayList<List<Edge>>();
    for (int i = 0; i < places; i++) graph.add(new ArrayList<>());
    for (Road r : roads)                                                     // never negative
        graph.get(r.from()).add(new Edge(r.to(), r.cost() + h[r.from()] - h[r.to()]));

    long[][] all = new long[places][];
    for (int i = 0; i < places; i++) {
        all[i] = dijkstra(graph, i);
        for (int j = 0; j < places; j++)
            if (all[i][j] != Long.MAX_VALUE) all[i][j] += h[j] - h[i];       // undo
    }
    return all;
}
```

If there is a negative cycle, `bellmanFord` throws the exception, and nothing else runs.

## Trade-offs

- **No negative costs? Skip it all**: run Dijkstra from each place.
- **Many roads per place**: Floyd-Warshall is simpler and faster.
- **Easy to divide**: after the heights, each Dijkstra is independent, and can run in its own thread.
- **Memory**: the answer still has one number per pair. If you use one row at a time, there is no need to store everything.
- **Small graphs**: with 500 places, Bellman-Ford from each one took 21 ms, less than the other two. Measure with your data.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 23, Section 23.3 "Johnson's algorithm for sparse graphs", pp. 662-667 — book
- [Introduction to Algorithms, 4th Edition (MIT Press)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
