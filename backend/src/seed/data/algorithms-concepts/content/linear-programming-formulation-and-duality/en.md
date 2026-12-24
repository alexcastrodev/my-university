---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A workshop has 40 boards and 60 hours of work:

| | Boards | Hours | Profit |
|---|---|---|---|
| Chair | 1 | 3 | 30 |
| Table | 2 | 1 | 40 |

How many of each one should it make? Only tables gives 20, and a profit of 800. Only chairs gives 20, and 600. The best mixes: **16 chairs and 12 tables, with a profit of 960**.

This is a **linear program**: a sum to maximize, and limits that are also sums. If you manage to write your problem like this, there are ready programs that solve it, even with thousands of variables.

This lesson shows how to write it, and a bonus that the solution gives for free: how much each resource is worth.

## Use Cases

- Production, mixtures, and diets with the lowest cost.
- Transport: from which depot to send to each store.
- Distributing machines or money between projects.

## Deep Dive

### Writing the problem

Three questions:

1. **What do you decide?** `c` chairs and `t` tables.
2. **What do you want?** Maximize `30c + 40t`.
3. **What are the limits?**
   - boards: `c + 2t ≤ 40`
   - hours: `3c + t ≤ 60`
   - nothing negative: `c ≥ 0`, `t ≥ 0`

Everything has to be a sum of variables, each one times a fixed number. `c × t` or `c²` are not allowed.

### The answer is in a corner

Each limit is a straight line that cuts the plane. What is left is a region with corners:

| Corner (chairs, tables) | Profit |
|---|---|
| (0, 0) | 0 |
| (20, 0) | 600 |
| (0, 20) | 800 |
| **(16, 12)** | **960** |

Imagine a ruler moving in the direction of the greatest profit. The last thing that it touches in the region is a corner, or a whole side, which also has corners.

So, among infinite points, it is enough to look at the corners. The [simplex method](simplex-tabular-method) walks from one to the other, always improving.

### How much is one more board worth?

I solved it again, changing one limit at a time:

| Limits | Profit | Difference |
|---|---|---|
| 40 boards, 60 hours | 960 | |
| **41** boards, 60 hours | 978 | **+18** |
| 40 boards, **61** hours | 964 | **+4** |

If someone sells a board for 10, buy it: it yields 18. If an extra hour costs 15, it is not worth it: it yields 4.

These values are called **shadow prices**, and the solver gives them ready, without solving again. They are worth it for small changes: with many more boards, another limit starts to decide.

### Duality: the other side of the same problem

Someone wants to **buy** all your resources. What is the lowest price that you would accept? For each product, the resources that it uses need to be worth at least its profit:

- chair: `1 × board + 3 × hour ≥ 30`
- table: `2 × board + 1 × hour ≥ 40`

Minimize `40 × board + 60 × hour`. The answer: board 18, hour 4. The total is 40 × 18 + 60 × 4 = **960**.

The same number, always. Any valid price gives a **ceiling** for the profit. When the two meet, it is proved that there is nothing better.

This also explains why the [maximum flow is equal to the minimum cut](max-flow-min-cut-ford-fulkerson): they are the two sides of one linear program.

## Trade-offs

- **The answer can be a fraction**: 2.3 trucks do not exist. Rounding down can be bad: in an example with limits `3x + 5y ≤ 17` and `2x + y ≤ 6`, and profit `5x + 4y`, the fractions (1.86 and 2.29) rounded down give 13. The best with whole numbers is 18. Use integer programming, with [branch and bound](branch-and-bound).
- **No answer**: the limits may contradict each other. The solver says "infeasible". Look for the last rule that you added.
- **Infinite answer**: "unbounded" means that a limit is missing.
- **Do not write the solver**: use HiGHS, OR-Tools, or `scipy.optimize.linprog`.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 29 "Linear Programming", Sections 29.1-29.3, pp. 853-876](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
