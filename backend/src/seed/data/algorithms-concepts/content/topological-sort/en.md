---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have tasks, and some can only start after others. In what order do you do them? The **topological sort** gives an order in which nobody comes before what they depend on.

In a test with 100 thousand tasks and 300 thousand dependencies, in Java 25, the order came out in **7 ms**. And it also showed something else: with enough people, everything would be done in only **21 rounds**.

This lesson shows how to find the order, what happens when there is a cycle, and how to discover the rounds.

## Use Cases

- Building the modules of a project, as Maven and Gradle do.
- Applying database migrations that depend on one another.
- Recalculating the cells of a spreadsheet.
- Choosing the order of the subjects in a course.

## Deep Dive

### Start with whoever waits for nothing

1. Count how many each task is waiting for.
2. The ones waiting for 0 are ready. Put them in a queue.
3. Take one. Each task that depended on it now waits for one less. If it reached 0, it is ready.

```java
static List<Integer> order(List<List<Integer>> graph) {   // a -> b: a comes before b
    int n = graph.size();
    int[] waiting = new int[n];              // how many each one still waits for
    for (var targets : graph) for (int b : targets) waiting[b]++;

    var ready = new ArrayDeque<Integer>();
    for (int i = 0; i < n; i++) if (waiting[i] == 0) ready.add(i);

    var order = new ArrayList<Integer>();
    while (!ready.isEmpty()) {
        int now = ready.remove();
        order.add(now);
        for (int b : graph.get(now)) if (--waiting[b] == 0) ready.add(b);
    }
    if (order.size() < n) throw new IllegalArgumentException("there is a cycle");
    return order;
}
```

It is the algorithm of Kahn, from 1962. Each task and each dependency is looked at once.

### Watch it

```viz
type: graph
node 0 wake 0 1
node 1 shower 1 0
node 2 coffee 1 2
node 3 dress 2 0
node 4 leave 3 1
edge 0 1 directed
edge 0 2 directed
edge 1 3 directed
edge 3 4 directed
edge 2 4 directed
---
visit 0 | wake waits for nothing: it is number 1.
traverse 0 1 | shower is now free.
traverse 0 2 | coffee is now free.
visit 1 | shower waits for nothing: it is number 2.
traverse 1 3 | dress is now free.
visit 2 | coffee waits for nothing: it is number 3.
traverse 2 4 | leave still waits for 1.
visit 3 | dress waits for nothing: it is number 4.
traverse 3 4 | leave is now free.
visit 4 | leave waits for nothing: it is number 5.
```

There is more than one correct answer: the coffee could come before the shower. If you need the result to be always the same, exchange the queue for a `PriorityQueue`.

### When there is a cycle

A waits for B, and B waits for A. Neither one ever reaches 0. The queue ends, and tasks are left over. That is why the code compares the size at the end.

Do not skip this check. Without it, the answer comes out **incomplete**, without any error, and the missing tasks are exactly the ones with a problem.

To say **which** tasks form the cycle, use the [strongly connected components](strongly-connected-components).

### What can run at the same time

In each round, do **everything** that is ready. In the test:

| | |
|---|---|
| Tasks | 100,000 |
| Rounds | 21 |
| Ready in the first round | 16,602 |

The number of rounds is the size of the longest chain of dependencies. No number of machines makes it smaller. To speed up a build, break the longest chain.

### Another way

[Depth-first search](depth-first-search) also gives the order: write down each task when it **finishes**, and invert the list at the end. A task only finishes after everything that depends on it, so in the inverted list it comes first. It needs a separate check for cycles.

## Trade-offs

- **It only works without cycles**: a cycle has no valid order. It is a problem to fix in the data.
- **It does not know how long each task takes**: it gives an order, not the best plan. For the critical path, see [shortest paths in DAGs](dag-shortest-paths).
- **Direction**: "a before b" and "a depends on b" are opposite arrows. It is the most common mistake. Test with 2 tasks.
- **Few changes**: if the graph changes all the time, calculating it all again each time may be a waste. With 7 ms for 100 thousand, it usually is not.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.2 "Directed Graphs", topological sort ("Depth-first orders and topological sort"), pp. 575-584 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 20.4 "Topological sort", pp. 573-576 — book
- [Princeton Algorithms, 4th Ed. — Topological.java (companion site)](https://algs4.cs.princeton.edu/42digraph/Topological.java.html) — doc
