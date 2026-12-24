---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Two programs sort the same numbers, in Java 25:

| Numbers | Insertion sort | `Arrays.sort` |
|---|---|---|
| 25,000 | 68 ms | 1.3 ms |
| 50,000 | 274 ms | 1.8 ms |
| 100,000 | 1,111 ms | 3.9 ms |
| 200,000 | **4,491 ms** | **7.9 ms** |

Look at each column downwards. The data doubled. The first took **4 times** longer in each line, and the second, about 2 times. With 1.6 million, the first would take almost 5 minutes, and the second, less than a tenth of a second.

This is the **order of growth**: not how long it takes, but how the time grows when the data grow.

## Use Cases

- Foreseeing whether a solution that is fast in the test will survive production.
- Comparing two ideas before writing them.
- Finding why a page became slow after a year, without anybody changing the code.
- Interviews: it is the question that comes after any solution.

## Deep Dive

### The Usual Ones

| Name | Notation | On doubling the data | Example |
|---|---|---|---|
| Constant | O(1) | equal | reading from a `HashMap` |
| Logarithmic | O(log n) | one more step | binary search |
| Linear | O(n) | 2 times | adding up a list |
| Linear times log | O(n log n) | a little more than 2 | sorting well |
| Quadratic | O(n²) | **4 times** | two nested loops |
| Exponential | O(2ⁿ) | the time **squared** | trying all the combinations |

With 1 million items and 1 billion operations per second: linear, 1 ms. Quadratic, 17 minutes. Exponential does not finish with 100 items.

### How to Find It in the Code

- A loop over the data: `n`.
- One loop inside another: multiply, `n × n`.
- One after the other: keep the larger.
- Cutting in half at each step: `log n`.

The danger is in the hidden loop. This has **one** visible loop, and is quadratic:

```java
for (String name : names)
    if (!result.contains(name)) result.add(name);
```

In an `ArrayList`, `contains` goes through the list. Change `result` to a `LinkedHashSet` and it becomes linear. A query to the database inside a loop is the same error.

### How to Discover It Without the Code

Run it with `n` and with `2n`, and divide the times:

| Ratio | It is probably |
|---|---|
| about 1 | constant or logarithmic |
| about 2 | linear, or n log n |
| about 4 | quadratic |
| about 8 | cubic |

Use sizes that take at least some hundredths of a second, and run a few times before, for Java to compile the code.

### What the Notation Throws Away

Big O ignores fixed multipliers. They matter when the data are few: with 16 numbers, insertion sort took 109 ns and a merge sort, 242 ns, although the second grows better. This is why the real ones change algorithm for small pieces.

It also ignores where the data are in memory, which can change the time several times.

### Worst, Average and the Three Letters

- **O**: grows **at most** like this.
- **Ω**: grows **at least** like this.
- **Θ**: both, exactly like this.

In conversation, people say O meaning Θ. What does make a difference is saying **which case**: a `HashMap` is O(1) on average, and an attacker can choose the worst one.

## Trade-offs

- **The notation compares ideas**, and not programs. Between two of the same order, measure.
- **Saving time usually costs memory**: the `Set` keeps another copy of the names.
- **Small `n` forever**: the simplest code wins. For the 27 states of a country, any search works.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 1.4 "Analysis of Algorithms", pp. 172-215 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 3 "Characterizing Running Times", Section 3.1, pp. 49-63 — book
- [Princeton Algorithms, 4th Ed. — Analysis of Algorithms (companion site)](https://algs4.cs.princeton.edu/14analysis/) — doc
