---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

What is the distance between **each pair** of places? Floyd-Warshall answers with three loops and one line of calculation. For 1,000 places, that is 1 million distances. It took 222 ms in Java 25.

It is so short that it seems impossible to get wrong. But the order of the loops matters:

| Outer loop | Wrong distances |
|---|---|
| The place in the middle (`k`) | 0% |
| The start (`i`), with `k` inside | **60%** |

And there is no exception. The table simply comes out wrong.

This lesson shows the idea, why `k` comes first, and up to what size it is worth using.

## Use Cases

- A table of distances between all the warehouses, or all the points of a small map.
- Knowing who can reach whom, for all the pairs.
- Finding if there is a negative cycle.

## Deep Dive

### Allow one more place at a time

Start with the direct roads. Now allow paths to pass through place 0. Some get shorter. Then allow 0 and 1. Then 0, 1 and 2. When all are allowed, you have the answer.

At each step, for each pair, there are only two possibilities:

- the best path does **not** pass through the new place `k`: nothing changes;
- it does: it goes from `i` to `k`, and from `k` to `j`. Both parts are already known.

```java
static final long NONE = Long.MAX_VALUE / 4;   // "no road", with room to add

static void floydWarshall(long[][] d) {        // d[i][i] = 0, and NONE where there is no road
    int n = d.length;
    for (int k = 0; k < n; k++)                // the place in the middle comes first
        for (int i = 0; i < n; i++) {
            if (d[i][k] == NONE) continue;
            for (int j = 0; j < n; j++)
                if (d[k][j] != NONE) d[i][j] = Math.min(d[i][j], d[i][k] + d[k][j]);
        }
}
```

It is [dynamic programming](dynamic-programming-fundamentals): each step uses the answers of the previous one.

### Why k is the outer loop

The step `k` needs **all** the distances using the places before it. If `k` is the inner loop, the code decides the distance from `i` to `j` only once, when the parts of the path are not ready yet. In my test with 500 places, 60% of the distances were wrong.

One way to remember: **first who is in the middle, then the ends**.

### Up to what size

Doubling the places multiplies the work by 8. And memory grows with the square.

| Places | 5 roads per place | Memory of the table |
|---|---|---|
| 500 | 29 ms | 2 MB |
| 1,000 | 222 ms | 8 MB |
| 2,000 | 1,837 ms | 32 MB |

By the calculation, 20 thousand places would need 3.2 GB and about half an hour. For large graphs with few roads, see [Johnson's algorithm](johnsons-algorithm-sparse-all-pairs).

### "No road" and overflow

It is tempting to use `Integer.MAX_VALUE` for "there is no road". But `Integer.MAX_VALUE + 5` gives -2,147,483,644, and the impossible path becomes the best of all. That is why the code uses a smaller value, `NONE`, and checks before adding.

### Negative costs

They work. If there is a negative cycle, some `d[i][i]` ends up smaller than 0: from the place to itself, with a gain. Check the diagonal at the end, because the method does not warn.

## Trade-offs

- **All the pairs or only one start**: for only one, use [Dijkstra](dijkstra-shortest-paths).
- **Simple and predictable**: the time does not depend much on the number of roads. With many roads, it is hard to beat.
- **A single change recalculates everything**: if a road changes, the easiest is to run it again.
- **The path**: it gives only the distance. To have the path, store in another table the next place of each pair.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 23.1 "Shortest paths and matrix multiplication", pp. 648-654 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 23.2 "The Floyd-Warshall algorithm", pp. 655-662 — book
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
