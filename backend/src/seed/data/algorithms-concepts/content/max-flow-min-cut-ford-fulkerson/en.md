---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

There are 200 people and 200 tasks. Each person knows how to do about 3. How many can get a task?

| How | People with a task |
|---|---|
| Each one takes the first free one | 163 |
| Maximum flow | **185** |

185 is the **maximum**: no other way of distributing does better.

**Maximum flow** asks how much can pass through a network, from a source to a destination, when each pipe has a limit. Many problems that do not look like water are solved by it. This lesson shows how it works, and how to find the bottleneck.

## Use Cases

- Distributing people among tasks, or requests among servers.
- How much traffic a network can carry, and which link to expand.
- Separating an image into object and background.

## Deep Dive

### Push while there is a path

1. Find a path from the source to the destination in which every pipe still has room.
2. Push as much as the tightest pipe allows.
3. Repeat until there is no path.

This is the method of Ford and Fulkerson. But something is missing.

### It must be possible to give back

Ana can do tasks 1 or 2. Beto can only do task 1. If Ana takes task 1 first, Beto is left without one.

The solution: when pushing through a pipe, open the same amount of room in the **opposite direction**. Going through it means "undo a part of what I decided". The path for Beto becomes: Beto takes task 1, Ana gives it back, and takes task 2.

```mermaid
graph LR
  S["Source"] --> A["Ana"]
  S --> B["Beto"]
  A -->|"gives back"| T1["Task 1"]
  A -->|"takes"| T2["Task 2"]
  B -->|"takes"| T1
  T1 --> F["Destination"]
  T2 --> F
```

It is this detail that took the result from 163 to 185.

### The code

```java
static long maxFlow(long[][] room, int source, int sink) {   // room: capacity left. It changes
    int n = room.length;
    long total = 0;
    while (true) {
        int[] from = new int[n];
        Arrays.fill(from, -1);
        from[source] = source;
        var queue = new ArrayDeque<Integer>(List.of(source));
        while (!queue.isEmpty() && from[sink] == -1) {        // the path with the fewest steps
            int now = queue.remove();
            for (int next = 0; next < n; next++)
                if (from[next] == -1 && room[now][next] > 0) { from[next] = now; queue.add(next); }
        }
        if (from[sink] == -1) return total;                   // no path left

        long amount = Long.MAX_VALUE;
        for (int v = sink; v != source; v = from[v]) amount = Math.min(amount, room[from[v]][v]);
        for (int v = sink; v != source; v = from[v]) {
            room[from[v]][v] -= amount;
            room[v][from[v]] += amount;                       // allows giving back later
        }
        total += amount;
    }
}
```

To distribute tasks: a pipe of 1 from the source to each person, of 1 from each person to each task they know, and of 1 from each task to the destination.

### Choose the shortest path

The method does not say **which** path to choose, and this matters. In a famous network with 4 places, pipes of capacity C, and one of capacity 1 in the middle:

| C | Rounds, choosing badly | Rounds, always the shortest path |
|---|---|---|
| 1,000 | 2,000 | 2 |
| 1,000,000 | **2,000,000** | 2 |

Choosing badly, each round passes through the middle pipe and pushes only 1. With [BFS](breadth-first-search), which finds the path with the fewest steps, this does not happen. This version is called Edmonds-Karp, and its limit depends only on the size of the network.

### The bottleneck

When there are no more paths, see which places the source can still reach. The full pipes that leave this group are the **minimum cut**: the cheapest set of pipes that, if removed, separates the source from the destination.

The maximum flow is always **equal** to the minimum cut. This has a practical use: to increase the flow, expand one of these pipes. Expanding any other does nothing.

## Trade-offs

- **The table of n by n**: it is simple, but with many places and few pipes it wastes memory and time. Use lists.
- **Faster versions**: for large networks, look for Dinic or push-relabel in a ready library.
- **It maximizes the quantity, not the quality**: if each pair has a cost, see [assignment](bipartite-matching-and-assignment-problem).
- **More than one answer**: the maximum value is one, but there can be several ways to reach it.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — "Network-Flow Algorithms" (Ford-Fulkerson algorithm, residual networks, maxflow-mincut theorem), pp. 888-899 — doc
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 24 "Maximum Flow," Section 24.2 "The Ford-Fulkerson method," pp. 676-696 — doc
- [Princeton Algorithms, 4th Ed. — Maximum Flow (companion site)](https://algs4.cs.princeton.edu/64maxflow/) — doc
