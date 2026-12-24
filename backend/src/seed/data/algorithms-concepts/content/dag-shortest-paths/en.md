---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

If a graph has no cycles, finding the shortest path becomes much easier. With 1 million places and 6 million links, in Java 25:

| How | Time |
|---|---|
| [Dijkstra](dijkstra-shortest-paths) | 823 ms |
| One pass in topological order | **36 ms** |

If the order is not ready yet, calculating it takes another 139 ms. It is still far less.

A graph with direction and without cycles is called a **DAG**. Tasks with dependencies always form one. That is why the most useful question here is usually the opposite one, the **longest** path: how many days does the project take, and which tasks cannot be late?

## Use Cases

- The minimum time of a project, a build, or a data pipeline.
- Discovering which step to speed up first.
- Shortest paths when some costs are negative, without cycles.

## Deep Dive

### One pass is enough

Do the [topological sort](topological-sort). In this order, when you reach a place, **all** the links that arrive at it have already been looked at. So its distance is final. There is no need for a heap to choose the closest one, nor to repeat anything.

```java
record Edge(int to, int cost) {}

static long[] fromStart(List<List<Edge>> graph, List<Integer> order, int start) {
    long[] best = new long[graph.size()];
    Arrays.fill(best, Long.MAX_VALUE);       // not reached
    best[start] = 0;
    for (int now : order) {                  // the topological order
        if (best[now] == Long.MAX_VALUE) continue;
        for (Edge e : graph.get(now))
            best[e.to()] = Math.min(best[e.to()], best[now] + e.cost());
    }
    return best;
}
```

Negative costs cause no problem. Dijkstra needs costs that never subtract because it finishes a place before seeing all the links. Here, everything has been seen.

### The project

Building a small house. Each task has a duration, and waits for others:

| Task | Days | Waits for |
|---|---|---|
| Foundation | 5 | |
| Walls | 10 | Foundation |
| Electricity | 4 | Walls |
| Plumbing | 6 | Walls |
| Painting | 3 | Electricity, Plumbing |

```mermaid
graph LR
  F["Foundation (5)"] --> P["Walls (10)"]
  P --> E["Electricity (4)"]
  P --> H["Plumbing (6)"]
  E --> T["Painting (3)"]
  H --> T
```

The longest path is Foundation, Walls, Plumbing, Painting: 5 + 10 + 6 + 3 = **24 days**. It is the **critical path**. If any of these tasks is 1 day late, the whole project is 1 day late.

Electricity is not on it. It can be 2 days late, and nobody notices.

### The code

```java
static List<Integer> criticalPath(List<List<Integer>> graph, int[] days, List<Integer> order) {
    int n = days.length;
    long[] start = new long[n];              // the earliest day each task can start
    int[] waitsFor = new int[n];
    Arrays.fill(waitsFor, -1);
    int last = order.getFirst();
    for (int now : order) {
        long end = start[now] + days[now];
        if (end > start[last] + days[last]) last = now;
        for (int next : graph.get(now))
            if (end > start[next]) { start[next] = end; waitsFor[next] = now; }
    }
    var path = new ArrayList<Integer>();
    for (int t = last; t != -1; t = waitsFor[t]) path.add(t);
    return path.reversed();
}
```

For each task, `start` keeps the latest end among the ones it waits for. `waitsFor` says which one that was. At the end, walk backwards from the last to finish.

### What to do with the answer

Making a task that is **not** on the critical path faster gains nothing. If electricity took 1 day instead of 4, the house would still take 24 days. In a build, it is the same: look at the critical path before optimizing.

And when you shorten the critical path, another one may become the longest. Calculate it again.

## Trade-offs

- **No cycles, always**: with a cycle there is no order. The topological sort itself finds the problem.
- **The longest path is only easy here**: in a graph with cycles, finding the longest path without repeating places is a problem without a known fast solution. See [P and NP](p-vs-np-and-reducibility).
- **It assumes unlimited people**: two tasks without dependencies run at the same time. If the same person does both, it takes longer.
- **Durations are estimates**: a task that is almost critical can become critical with a small delay.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.4 "Shortest Paths", "Shortest paths in edge-weighted DAGs" (Algorithm 4.10) and "Longest paths" (Proposition T), pp. 658-663 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 22.2 "Single-source shortest paths in directed acyclic graphs", pp. 616-619 — book
- [Princeton Algorithms, 4th Ed. — Shortest Paths (companion site)](https://algs4.cs.princeton.edu/44sp/) — doc
- [Introduction to Algorithms, 4th Edition (MIT Press)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
