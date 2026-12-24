---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Depth-first search (**DFS**) explores like someone in a maze: it follows a path until the end, goes back to the last fork, and tries another. In code, it is a method that calls itself, with 3 lines.

These 3 lines have a trap. In a graph that is a line with 200 thousand places, in Java 25:

| Version | Result |
|---|---|
| Recursive | **StackOverflowError** |
| With its own stack | 1.4 ms |

This lesson shows both versions, and two things that DFS does very well: counting separate parts and finding cycles.

## Use Cases

- Counting how many separate parts a network has.
- Discovering circular dependencies between modules.
- Walking through folders inside folders.
- Being the base of other algorithms, such as [strongly connected components](strongly-connected-components).

## Deep Dive

### Going as deep as possible

```java
static void visit(List<List<Integer>> graph, int now, boolean[] seen) {
    seen[now] = true;
    for (int next : graph.get(now))
        if (!seen[next]) visit(graph, next, seen);
}

static int countParts(List<List<Integer>> graph) {
    var seen = new boolean[graph.size()];
    int parts = 0;
    for (int i = 0; i < graph.size(); i++)
        if (!seen[i]) { parts++; visit(graph, i, seen); }
    return parts;
}
```

`visit` marks everything it can reach. `countParts` starts again from the first one not yet seen. Each new start is a separate part.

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
visit A | Enter A.
traverse A B | B is new: go there right away.
visit B | Enter B.
traverse B D | D is new: go there right away.
visit D | Enter D.
traverse D C | C is new: go there right away.
visit C | Enter C.
mark D | C is finished: back to D.
traverse D F | F is new: go there right away.
visit F | Enter F.
traverse F E | E is new: go there right away.
visit E | Enter E.
mark F | E is finished: back to F.
mark D | F is finished: back to D.
mark B | D is finished: back to B.
mark A | B is finished: back to A.
```

Compare with [BFS](breadth-first-search) in the same graph: there, A visited B and C before going on. Here, it only comes back to A when there is nothing new.

### Without recursion

Each call uses a piece of the stack of the thread, which is small. In a graph that comes from outside, you do not control the depth. So keep your own stack, in the common memory:

```java
static void visitWithStack(List<List<Integer>> graph, int start, boolean[] seen) {
    var stack = new ArrayDeque<Integer>();
    stack.push(start);
    while (!stack.isEmpty()) {
        int now = stack.pop();
        if (seen[now]) continue;
        seen[now] = true;
        for (int next : graph.get(now))
            if (!seen[next]) stack.push(next);
    }
}
```

Here the mark is made when **leaving** the stack, and this is on purpose: this way it goes deep, as in recursion. A place may enter more than once, but only once for each link, so there is no explosion.

### Finding a cycle

A cycle is a path that returns to itself. To say "I have already been here" is not enough: two different paths can reach the same place, without any cycle. What matters is whether that place is on the **current path**. So there are three states:

```java
static final int NEW = 0, OPEN = 1, DONE = 2;

static boolean hasCycle(List<List<Integer>> graph) {
    int[] state = new int[graph.size()];
    for (int i = 0; i < graph.size(); i++)
        if (state[i] == NEW && cycleFrom(graph, i, state)) return true;
    return false;
}

static boolean cycleFrom(List<List<Integer>> graph, int now, int[] state) {
    state[now] = OPEN;                       // it is on the current path
    for (int next : graph.get(now)) {
        if (state[next] == OPEN) return true;    // we came back to the path
        if (state[next] == NEW && cycleFrom(graph, next, state)) return true;
    }
    state[now] = DONE;                       // left the path, without a cycle
    return false;
}
```

- `NEW`: never seen.
- `OPEN`: it is on the path from the start to here.
- `DONE`: it and everything after it have been checked.

If you find an `OPEN` one, you came back to your own path: it is a cycle.

### Which one to choose

| Question | Use |
|---|---|
| Which path has the fewest steps? | [BFS](breadth-first-search) |
| Can I get there? | Either one |
| Is there a cycle? In what order do I do things? | DFS, or [topological sort](topological-sort) |
| Try all the possibilities | DFS, with [backtracking](backtracking) |

## Trade-offs

- **It does not find the shortest path**: it finds one, which may be enormous.
- **Recursion is clearer, a stack is safer**: use recursion when the depth is known and small.
- **Memory**: DFS stores the current path, and BFS stores a whole circle. In wide graphs, DFS uses less.
- **Links in both directions**: in a graph without direction, going to a neighbor and coming back is not a cycle. The code above is for links with a direction.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 4.1 "Undirected Graphs", "Depth-first search" and "Connected components", pp. 530-537, 543-547 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 20 "Elementary Graph Algorithms", Section 20.3 "Depth-first search", pp. 563-572 — book
- [Princeton Algorithms, 4th Ed. — Undirected Graphs (companion site)](https://algs4.cs.princeton.edu/41graph/) — doc
