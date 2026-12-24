---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have a list of bills, and want to choose which ones to pay today, getting as **close as possible** to the balance, without going over it. It is the **subset sum**.

With large values, each combination gives a different sum, and the number of sums doubles with each bill. Measured in Java 25, with values of up to 1 billion:

| Bills | Exact | Accepting an error of 1% | Real error |
|---|---|---|---|
| 20 | 283 ms | 5.9 ms | 0.03% |
| 22 | 1,351 ms | **8.4 ms** | 0.01% |
| 100 | impossible | 1,343 ms | at most 0.003% |

You **choose** the error, and the time depends on it. This is called an approximation scheme. This lesson shows how it works, with one idea: throwing away sums that are almost equal.

## Use Cases

- Choosing payments or files that fill a limit.
- Dividing work between two machines in a balanced way.
- Learning a technique that also works for the knapsack.

## Deep Dive

### The exact way: all the possible sums

Start with the sum 0. For each value, add to each sum that already exists. With 1, 4 and 5:

| After | Possible sums |
|---|---|
| start | 0 |
| 1 | 0, 1 |
| 4 | 0, 1, 4, 5 |
| 5 | 0, 1, 4, 5, 6, 9, 10 |

At the end, take the largest one that does not go over the target. The problem is that the list can double at each step. With 100 values, it would not fit in any computer.

### Throwing away near twins

If you have the sums 1,000,000 and 1,000,003, do you need both? For an error of 1%, no. Keep the first, and skip the ones that are too close to it:

```java
static long closest(int[] values, long target, double error) {   // error 0: exact
    double step = 1 + error / (2.0 * values.length);
    var sums = new TreeSet<Long>(List.of(0L));
    for (int value : values) {
        var next = new TreeSet<Long>(sums);
        for (long s : sums) if (s + value <= target) next.add(s + value);
        sums = new TreeSet<>();
        double last = -1;
        for (long s : next) if (s > last * step) { sums.add(s); last = s; }   // skip near twins
    }
    return sums.last();
}
```

Each value can add a little more error. That is why the permitted error is divided by the number of values: `error / (2 * n)`. At the end, the total stays within the limit.

It always throws away the **larger** of the two twins. So the sum kept is a real one, and never goes over the target.

### Why the list stays small

The sums kept grow by at least a small percentage each time. From 1 to 5 billion, with steps of this size, there is a limited number of them. The list no longer doubles.

The time grows with the number of values and with `1 / error`, always in a polynomial way. An error 10 times smaller costs about 10 times more, and not a billion times more.

It is the best type of approximation that a [hard problem](p-vs-np-and-reducibility) can have. Few have it: for the [vertex cover](approximation-algorithms-vertex-cover), it is not possible to choose the error, unless P = NP.

### If the values are small

If the target is up to a few million, there is no need to approximate. Use a table with one position for each sum, as in the [knapsack](knapsack-01-vs-fractional). It is exact and fast.

The approximation is for **large numbers**.

## Trade-offs

- **The real error is usually much smaller**: in the tests, 1% permitted gave 0.03% or less.
- **It gives the sum, not the bills**: to know which ones, store where each sum came from.
- **Negative values**: this version does not accept them.
- **Money**: use whole numbers, in cents. And explain to whoever uses it that the result is approximate.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 35 "Approximation Algorithms", Section 35.5 "The subset-sum problem", pp. 1124-1130](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
