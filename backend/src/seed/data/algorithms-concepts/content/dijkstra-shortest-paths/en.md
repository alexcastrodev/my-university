---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

What is the shortest path when each road has a **different length**? Fewer roads does not mean less distance. Dijkstra's algorithm finds the shortest path from one place to **all** the others. Measured in Java 25, with 5 roads per place:

| Places | Looking for the closest in a list | With a heap |
|---|---|---|
| 10 thousand | 103 ms | 2 ms |
| 50 thousand | 1,568 ms | **13 ms** |
| 1 million | not measured | 990 ms |

This lesson shows how it works, a detail of the queue that confuses many people, and why no cost can be negative.

## Use Cases

- Routes on maps and in games.
- Choosing the path of packets in a network, as OSPF does.
- Any problem of "lowest total cost" made of steps.

## Deep Dive

### Always the closest

1. The start has distance 0. The others, infinite.
2. Take the closest place not yet finished. Its distance is **final**.
3. For each neighbor, see if going through here is better. If so, write it down.
4. Repeat.

Why is it final? Any other path would have to pass through a place that is already farther away. And no road subtracts distance.

```java
record Edge(int to, int cost) {}
record Stop(int place, long distance) {}

static long[] dijkstra(List<List<Edge>> graph, int start) {
    long[] best = new long[graph.size()];
    Arrays.fill(best, Long.MAX_VALUE);       // not reached yet
    var queue = new PriorityQueue<Stop>(Comparator.comparingLong(Stop::distance));
    best[start] = 0;
    queue.add(new Stop(start, 0));
    while (!queue.isEmpty()) {
        Stop now = queue.remove();
        if (now.distance() > best[now.place()]) continue;   // old: a better one was found
        for (Edge e : graph.get(now.place())) {
            long distance = now.distance() + e.cost();
            if (distance < best[e.to()]) {
                best[e.to()] = distance;
                queue.add(new Stop(e.to(), distance));
            }
        }
    }
    return best;
}
```

### Watch it

The roads: A-B 4, A-C 1, C-B 2, C-D 5, B-D 1, B-E 6, D-E 2.

```viz
type: graph
node A A 0 1
node C C 1 0
node B B 1 2
node D D 2 1
node E E 3 1
edge A B directed
edge A C directed
edge C B directed
edge C D directed
edge B D directed
edge B E directed
edge D E directed
---
visit A | A is the closest one: 0 is final.
mark B | B: 0 + 4 = 4.
mark C | C: 0 + 1 = 1.
traverse A C | The best way to C comes from A.
visit C | C is the closest one: 1 is final.
mark B | B: 1 + 2 = 3, better than 4.
mark D | D: 1 + 5 = 6.
traverse C B | The best way to B comes from C.
visit B | B is the closest one: 3 is final.
mark D | D: 3 + 1 = 4, better than 6.
mark E | E: 3 + 6 = 9.
mark B | An old note for B, with 4: ignore it.
traverse B D | The best way to D comes from B.
visit D | D is the closest one: 4 is final.
mark E | E: 4 + 2 = 6, better than 9.
mark D | An old note for D, with 6: ignore it.
traverse D E | The best way to E comes from D.
visit E | E is the closest one: 6 is final.
mark E | An old note for E, with 9: ignore it.
```

The direct road from A to B costs 4. Going through C costs 3.

### Old notes in the queue

When it finds a better path to B, the code does **not** change the note that was already in the queue. `PriorityQueue` does not allow this. It adds another one. The good one comes out first, and, when the old one comes out, the line with `continue` throws it away.

If you forget this line, the result is still correct, but the program repeats work.

### A negative cost breaks the reasoning

"Final" is only true if no road subtracts. With a negative cost, a longer path can become shorter later. The version in many books, which never goes back to a finished place, gives a **wrong** answer.

The version above goes back, and gets it right if there is no negative cycle. But the price can be terrible. I built bad cases:

| Places | Times the code processed a place |
|---|---|
| 21 | 3,070 |
| 31 | 98,302 |
| 41 | **3,145,726** |

Each 10 places multiply the work by 32. For negative costs, use [Bellman-Ford](bellman-ford-shortest-paths).

### The path, not only the distance

As in [BFS](breadth-first-search), store where each one came from, at the moment when the distance improves. At the end, walk backwards.

## Trade-offs

- **If all the costs are equal, use BFS**: it gives the same answer, and does not need a heap.
- **One destination only**: stop when it **leaves** the queue. When it enters, the distance may still improve.
- **Maps**: Dijkstra goes in all directions. **A\*** adds an estimate of what is left, such as the straight line, and looks at far fewer places.
- **Use `long`**: with `int`, the sum of many roads can overflow and become negative.
- **Between all the pairs**: run it once per place, or see [Floyd-Warshall](floyd-warshall-all-pairs-shortest-paths).

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.4 "Shortest Paths", "Dijkstra's algorithm", pp. 652-657 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 22 "Single-Source Shortest Paths" (Relaxation, pp. 609-611) and Section 22.3 "Dijkstra's Algorithm", pp. 620-624 — book
- [Princeton Algorithms, 4th Ed. — Shortest Paths (companion site)](https://algs4.cs.princeton.edu/44sp/) — doc
- [Introduction to Algorithms, 4th Edition (MIT Press)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
