---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You need to calculate A × B × C. The result is the same if you do `(A × B) × C` or `A × (B × C)`. The time is not:

| Order | Multiplications | Time in Java 25 |
|---|---|---|
| `(A × B) × C` | 20,000,000 | 5.4 ms |
| `A × (B × C)` | **200,000** | **0.11 ms** |

A is 1,000 × 10, B is 10 × 1,000, and C is 1,000 × 10. The first order creates a matrix with 1 million positions in the middle of the way. The second creates one with 100.

With more matrices, the number of orders explodes: for 20, there are 1.8 billion. This lesson shows how to find the best one with [dynamic programming](dynamic-programming-fundamentals).

## Use Cases

- Libraries that multiply many matrices: `numpy.linalg.multi_dot` does this.
- Choosing the order of the joins in a database, which is a similar problem.

## Deep Dive

### How much a multiplication costs

A matrix of `a × b` by another of `b × c` costs `a · b · c` multiplications, and gives one of `a × c`. The `b` in the middle disappears.

So it is good to get rid of the large dimensions early.

### Think about the last one

Whatever the order, there is a **last** multiplication. It joins a piece on the left with a piece on the right:

`(A1 ... Ak) × (Ak+1 ... An)`

If you knew the best `k`, you would only need to solve each piece in the best way. You do not know it, so test all of them. And the same pieces appear many times, so store the answers.

### The code

`size` has the dimensions in a row. For matrices of 1,000 × 10, 10 × 1,000 and 1,000 × 10, it is `{1000, 10, 1000, 10}`.

```java
static long cheapest(int[] size) {                 // matrix i has size[i] rows and size[i + 1] columns
    int n = size.length - 1;
    long[][] cost = new long[n][n];
    for (int length = 2; length <= n; length++)
        for (int i = 0; i + length <= n; i++) {
            int j = i + length - 1;
            cost[i][j] = Long.MAX_VALUE;
            for (int k = i; k < j; k++)            // the last multiplication splits here
                cost[i][j] = Math.min(cost[i][j],
                        cost[i][k] + cost[k + 1][j] + (long) size[i] * size[k + 1] * size[j + 1]);
        }
    return cost[0][n - 1];
}
```

It solves first the pieces with 2 matrices, then those with 3, up to all of them. This order guarantees that the smaller pieces are ready.

| Matrices | Possible orders | How long to find the best |
|---|---|---|
| 15 | 2.7 million | less than 1 ms |
| 20 | 1.8 billion | less than 1 ms |
| 500 | impossible to write | **27 ms** |

### A longer example

Four matrices, with dimensions `{10, 1000, 10, 1000, 10}`. From left to right, there are 300,000 multiplications. The best order, `(A × B) × (C × D)`, needs 201,000.

### The pattern: intervals

What is stored is the answer for each **stretch** from `i` to `j`, and each one is divided at some point `k`. The same pattern solves other problems:

- the best binary search tree, when some keys are more used;
- the cheapest way of cutting a bar at several points;
- how to understand a sentence with an ambiguous grammar.

If your problem speaks of "joining neighbors", try this pattern.

## Trade-offs

- **It only chooses the order of the parentheses**: it does not change the matrices of place. A × B is different from B × A.
- **Time n³**: 500 matrices are fast. For thousands, there are quicker algorithms.
- **Counting multiplications is an approximation**: the cache and the processor also count. In the example, 100 times fewer multiplications gave about 50 times less time.
- **If all are square and of the same size**, every order costs the same.

## Documentation Links

- [Introduction to Algorithms, 4th Edition](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Cormen, Leiserson, Rivest, Stein — Section 14.2 "Matrix-chain multiplication", pp. 373-381 — doc
