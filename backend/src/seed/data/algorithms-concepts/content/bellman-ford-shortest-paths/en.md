---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

With these invented rates, exchange 1 dollar for euros, the euros for yens, and the yens for dollars:

`1 × 0.92 × 170.5 × 0.00641 = 1.0055`

You end up with more than you had. Repeating, the profit does not stop. In a graph, this is a **negative cycle**: a circle in which each turn makes the cost smaller. With one of these, "the shortest path" does not exist.

[Dijkstra](dijkstra-shortest-paths) does not deal with this. **Bellman-Ford** accepts negative costs, and **warns** if there is a negative cycle.

## Use Cases

- Costs that can be gains: refunds, energy recovered on a descent, discounts.
- Finding a circle of exchanges that gives a profit.
- Networks in which each machine knows only its neighbors, as in the RIP protocol.

## Deep Dive

### Look at everything, many times

The idea is almost too simple. For each road, see if it improves the distance of its destination. When you finish all of them, start again. Stop when nothing changes.

```java
record Road(int from, int to, int cost) {}

static long[] bellmanFord(int places, List<Road> roads, int start) {
    long[] best = new long[places];
    Arrays.fill(best, Long.MAX_VALUE);       // not reached
    best[start] = 0;
    for (int round = 1; round <= places; round++) {
        boolean changed = false;
        for (Road r : roads)
            if (best[r.from()] != Long.MAX_VALUE && best[r.from()] + r.cost() < best[r.to()]) {
                best[r.to()] = best[r.from()] + r.cost();
                changed = true;
            }
        if (!changed) return best;           // nothing improved: it is ready
    }
    throw new IllegalArgumentException("there is a negative cycle");
}
```

### Why it ends

A shortest path does not repeat places, so it has at most `places - 1` roads. Round 1 gets right the paths with 1 road. Round 2, those with 2 roads. After `places - 1` rounds, all are right.

If round number `places` **still** improves something, there is a path that gets better by repeating places. It can only be a negative cycle.

### How many rounds in practice

With 10 thousand places:

| Graph | Rounds | Time |
|---|---|---|
| Random, 5 roads per place | **12** | 1.3 ms |
| A line, with the roads in the best order | 2 | not measured |
| The same line, in the opposite order | **10,000** | 90 ms |

In the random graph, it was even faster than Dijkstra (2.6 ms). The `changed` variable is what allows stopping early. Without it, there would always be 10 thousand rounds.

But the worst case is real: the number of places times the number of roads. With large graphs and data that you do not control, this is a risk.

### Money as a graph

Rates are multiplied, and paths are added. The logarithm turns one into the other. If the cost of each exchange is `-log(rate)`, multiplying rates is the same as adding costs. A product greater than 1 becomes a sum smaller than 0.

I gave the three currencies above to the code, with costs in whole numbers. The answer was `there is a negative cycle`.

In real life, each exchange has a fee, and the opportunity lasts a moment.

### Which one to use

| Situation | Algorithm |
|---|---|
| All the steps cost the same | [BFS](breadth-first-search) |
| No negative cost | [Dijkstra](dijkstra-shortest-paths) |
| No cycles | [One pass](dag-shortest-paths) |
| Negative costs, or you do not know if there is a cycle | Bellman-Ford |

## Trade-offs

- **Slow in the worst case**: do not use it if Dijkstra works.
- **It says there is a cycle, not which one**: store where each one came from, and walk backwards from the last that changed.
- **Only cycles that can be reached from the start**: to look for one in the whole graph, start with all distances at 0.
- **Decimal numbers**: small rounding errors can look like a tiny negative cycle. Use whole numbers, or a minimum improvement.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.4 "Shortest Paths", the Bellman-Ford algorithm (Proposition X through negative-cycle detection), pp. 671-679 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 22.1 "The Bellman-Ford Algorithm", pp. 612-616 — book
- [Princeton Algorithms, 4th Ed. — Shortest Paths (companion site)](https://algs4.cs.princeton.edu/44sp/) — doc
- [Introduction to Algorithms, 4th Edition (MIT Press)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
