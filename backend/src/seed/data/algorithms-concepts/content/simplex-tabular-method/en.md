---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In a [linear program](linear-programming-formulation-and-duality), the best answer is in a corner. But how many corners are there? With 300 products and 300 limits, there can be more than 10¹⁷⁰. Testing all of them is impossible.

The **simplex method** begins in one corner and goes to a neighbor that is better. When there is none, it has finished. With random problems, in Java 25:

| Products and limits | Time |
|---|---|
| 10 and 10 | 0.03 ms |
| 100 and 100 | 1.6 ms |
| 300 and 300 | **17 ms** |

It was created by George Dantzig in 1947, and is still in the solvers of today. This lesson does it by hand, with the workshop of chairs and tables.

## Use Cases

- Understanding what a solver does, and its messages.
- Reading the shadow prices of a solution.
- Studying operations research.

## Deep Dive

### The problem

Maximize `30 × chairs + 40 × tables`, with:

- boards: `chairs + 2 × tables ≤ 40`
- hours: `3 × chairs + tables ≤ 60`

First trick: transform "at most" into "equal", adding what is **left over**:

- `chairs + 2 × tables + boards left = 40`
- `3 × chairs + tables + hours left = 60`

### The first table

Start by making nothing. So 40 boards and 60 hours are left over, and the profit is 0:

|  | chairs | tables | boards left | hours left | total |
|---|---|---|---|---|---|
| boards left | 1 | 2 | 1 | 0 | 40 |
| hours left | 3 | 1 | 0 | 1 | 60 |
| profit | -30 | -40 | 0 | 0 | 0 |

The last row has the profits with the sign changed. A **negative** number there says: "making this one still improves".

### Which one enters, which one leaves

**Enters**: chairs, with -30. (Tables would also work. The code takes the first that improves.)

**Leaves**: how far can you go? Divide the total by the number in the column:

- boards: 40 / 1 = 40 chairs
- hours: 60 / 3 = **20** chairs

The hours end first. They are the limit. So chairs enter in the place of "hours left".

Now fix the table: divide the row of hours by 3, and subtract it from the others until the column of chairs has only that 1:

|  | chairs | tables | boards left | hours left | total |
|---|---|---|---|---|---|
| boards left | 0 | 5/3 | 1 | -1/3 | 20 |
| **chairs** | 1 | 1/3 | 0 | 1/3 | 20 |
| profit | 0 | -30 | 0 | 10 | 600 |

20 chairs, 20 boards left over, and a profit of 600. We are in another corner.

### One more time

There is still a negative one: tables, with -30. Which one ends first?

- boards: 20 / (5/3) = **12**
- chairs: 20 / (1/3) = 60

Tables enter in the place of "boards left":

|  | chairs | tables | boards left | hours left | total |
|---|---|---|---|---|---|
| **tables** | 0 | 1 | 3/5 | -1/5 | 12 |
| **chairs** | 1 | 0 | -1/5 | 2/5 | 16 |
| profit | 0 | 0 | 18 | 4 | 960 |

There is no negative number in the last row. It is finished: **12 tables, 16 chairs, profit 960**.

And look at the 18 and the 4 in the last row. They are the shadow prices: how much one more board and one more hour are worth.

### The path

```mermaid
graph LR
  A["(0, 0) profit 0"] --> B["(20, 0) profit 600"]
  B --> C["(16, 12) profit 960"]
```

### The code

```java
static double[] maximize(double[][] use, double[] limit, double[] profit) {   // limits are 0 or more
    int m = limit.length, n = profit.length;
    double[][] t = new double[m + 1][n + m + 1];
    int[] basic = new int[m];
    for (int i = 0; i < m; i++) {
        System.arraycopy(use[i], 0, t[i], 0, n);
        t[i][n + i] = 1;                                   // the leftover of this resource
        t[i][n + m] = limit[i];
        basic[i] = n + i;
    }
    for (int j = 0; j < n; j++) t[m][j] = -profit[j];
    while (true) {
        int in = 0;
        while (in < n + m && t[m][in] > -1e-9) in++;       // the first that still improves
        if (in == n + m) break;
        int out = -1;
        for (int i = 0; i < m; i++) {                      // which resource ends first?
            if (t[i][in] <= 1e-9) continue;
            double gap = out < 0 ? -1 : t[i][n + m] / t[i][in] - t[out][n + m] / t[out][in];
            if (gap < -1e-12 || (Math.abs(gap) <= 1e-12 && basic[i] < basic[out])) out = i;
        }
        if (out < 0) throw new ArithmeticException("no limit");
        pivot(t, out, in);
        basic[out] = in;
    }
    double[] answer = new double[n];
    for (int i = 0; i < m; i++) if (basic[i] < n) answer[basic[i]] = t[i][n + m];
    return answer;
}

static void pivot(double[][] t, int row, int col) {
    double by = t[row][col];
    for (int j = 0; j < t[row].length; j++) t[row][j] /= by;
    for (int i = 0; i < t.length; i++) {
        double times = t[i][col];
        if (i != row && times != 0)
            for (int j = 0; j < t[i].length; j++) t[i][j] -= times * t[row][j];
    }
}
```

If no row limits whoever enters, the profit can grow without end, and the code warns.

### It can go around in circles

Sometimes a step does not improve the profit, and the method can return to the same table forever. **Bland's rule** prevents this: always choose the **first** column that improves and, in a tie, the row with the smallest index. It is what the code does. It is safe, but usually takes more steps than choosing the most negative one.

## Trade-offs

- **The worst case is exponential**: there are problems built so that it visits all the corners. In real ones, this almost never happens.
- **The other family**: interior point methods go through the middle of the region. Good solvers have both.
- **If making nothing is not allowed**, such as "at least 10 chairs", it is necessary to find a first corner before. This code does not do that.
- **`double` accumulates errors**: that is why there is the `1e-9`. Serious solvers take much more care of this.
- **Large real problems are almost all zeros**: solvers store only what is not zero.

## Documentation Links

- [Hamdy A. Taha — *Operations Research: An Introduction*, 8th Edition (Pearson/Prentice Hall, 2007-2008)](https://www.pearson.com/en-us/subject-catalog/p/operations-research-an-introduction/P200000003221/9780137625727) — book
- [Simplex algorithm — Wikipedia](https://en.wikipedia.org/wiki/Simplex_algorithm) — doc
- [George Dantzig — Wikipedia](https://en.wikipedia.org/wiki/George_Dantzig) — doc
- [Bland's rule — Wikipedia](https://en.wikipedia.org/wiki/Bland%27s_rule) — doc
