---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A delivery van needs to pass through all the cities and return. What is the shortest route? I tested all of them, in Java 25:

| Cities | Routes | Time |
|---|---|---|
| 9 | 40,320 | 8 ms |
| 10 | 362,880 | 45 ms |
| 11 | 3,628,800 | 390 ms |
| 20 | 1.2 × 10¹⁷ | about **400 years**, by calculation |

A faster computer does not solve it: one that is a thousand times faster gains only two or three cities.

Nobody knows an algorithm that is always fast for this problem. Nobody has proved that it does not exist either. It is the question of **P versus NP**, and it is worth a million dollars.

This lesson shows what that means, and what matters in practice: recognizing these problems, and knowing what to do.

## Use Cases

- Noticing, before losing weeks, that a task has no known fast solution.
- Explaining to the team why "the perfect one" is not possible, and what is possible.

## Deep Dive

### P: easy to solve

Problems with an algorithm whose time grows as n, n², or n³. Sorting, finding [the shortest path](dijkstra-shortest-paths), and [maximum flow](max-flow-min-cut-ford-fulkerson) are in P.

### NP: easy to check

If someone **gives** you the answer, you check it quickly. "Is there a route of less than 100 km?" Finding one is difficult. But, given a route, just add up the distances.

NP does not mean "not polynomial". Everything in P is also in NP: whoever can solve, can check.

The question is the opposite: is everything that is easy to **check** also easy to **solve**? Almost everyone believes that it is not. Nobody has proved it.

### NP-complete: the hardest ones of NP

There is a group of problems with an incredible property: if **one** of them has a fast algorithm, **all** the problems of NP do. There are thousands, and in more than 50 years nobody has found a fast one for any of them.

### Reduction: turning one problem into another

To show that your problem is hard, show that **a known hard problem fits inside it**. If yours had a quick solution, the other would too.

The direction confuses many people:

- Known hard problem → yours: proves that yours is **hard**.
- Yours → an easy problem: **solves** yours.

See examples in [NP-completeness proofs](np-completeness-proofs-and-problem-catalog).

### Small changes, large differences

| Easy | Hard |
|---|---|
| Shortest path between two places | Shortest route through all of them |
| Longest path [without cycles](dag-shortest-paths) | Longest path in any graph |
| Knapsack [with items that can be cut](knapsack-01-vs-fractional) | Without cutting |
| Pairs between two groups | Groups of three |

If your problem looks like the ones on the right, be suspicious early.

### What to do then

"Hard" speaks of the worst case, of any size, with the perfect answer. Give up one of the three:

1. **Is the size small?** Use a better exact algorithm. With dynamic programming, 18 cities took 116 ms.
2. **Is a good answer enough?** Use a heuristic. For 1,000 cities, a simple one took 81 ms, and its route is at most 20% longer than the best possible.
3. **Do you need a guarantee?** Use an [approximation algorithm](approximation-algorithms-vertex-cover).
4. **Do you need the best?** Try a solver, with [branch and bound](branch-and-bound). Real cases are often much easier than the worst.

## Trade-offs

- **Do not use "it is NP-complete" as an excuse**: knapsacks with 100 items are solved in less than 1 ms.
- **P is not always fast**: n¹⁰ is in P, and does not work for anything.
- **Not every hard problem is NP-complete**: for factoring large numbers, no fast algorithm is known, but nobody has shown that it is NP-complete either.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, "Algorithms", 4th Edition (Addison-Wesley, 2011) — Chapter 6 "Context" — Intractability, pp. 911-919 — book
- Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4th Edition (MIT Press, 2022) — Chapter 34 "NP-Completeness", Sections 34.1-34.3, pp. 1048-1071 — book
- [Clay Mathematics Institute — P vs NP Problem (Millennium Prize Problems)](https://www.claymath.org/millennium/p-vs-np/) — doc
