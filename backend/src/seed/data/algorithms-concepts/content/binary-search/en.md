---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Finding a number in a sorted array, in Java 25:

| Items | One by one | Binary |
|---|---|---|
| 8 | **1.6 ns** | 3.4 ns |
| 32 | **3.5 ns** | 5.0 ns |
| 128 | 14.6 ns | **11.2 ns** |
| 1 million | 94 µs | **69 ns** |
| 100 million | **11 ms** | **150 ns** |

Look at the middle. If it is smaller than what you want, throw away the first half. Otherwise, throw away the second. In 27 steps, 100 million become one.

It only works if the data are **in order**. And with a few dozen items, going one by one wins.

## Use Cases

- Searching in sorted lists, and finding the neighbors: "the first event after 3 pm".
- Discovering which version introduced an error: `git bisect` is a binary search.
- Finding the smallest value that works: how many servers are enough?
- Inside each page of a [database index](b-trees-disk-based-search).

## Deep Dive

### The Version Worth Memorizing

Instead of "find the 3", answer **"where is the first that is not smaller than 3?"**:

```java
static int firstAtLeast(int[] sorted, int target) {
    int lo = 0, hi = sorted.length;
    while (lo < hi) {
        int mid = (lo + hi) >>> 1;
        if (sorted[mid] < target) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}
```

```viz
type: moves
mark 4 | The middle is 7, not smaller than 3: the answer is here or before.
mark 2 | The middle is 3, not smaller than 3: the answer is here or before.
mark 1 | The middle is 3, not smaller than 3: the answer is here or before.
mark 0 | The middle is 1, smaller than 3: the answer is after it.
mark 1 | Nothing left to divide: the first 3 is at position 1.
---
1
3
3
3
7
9
12
15
```

It is more useful than a yes or no:

- Does it exist? `i < a.length && a[i] == target`.
- How many of them are there? `firstAtLeast(a, 4) - firstAtLeast(a, 3)`.
- Where to insert it? At `i`.

### Three Errors

**1. The sum overflows.** With `lo` and `hi` in 1.5 and 1.6 billion:

| | Middle |
|---|---|
| `(lo + hi) / 2` | **-597,483,648** |
| `(lo + hi) >>> 1` | 1,550,000,000 |

This error was in Java itself for almost ten years. Nobody noticed until there were arrays large enough.

**2. It never ends.** If you use `lo = mid`, with two items the middle is always the first, and nothing changes. Either `lo = mid + 1` or `hi = mid`: the interval needs to get smaller in every step.

**3. Mixing the borders.** Decide whether `hi` is included, and maintain it throughout. Here it **is not**: that is why it begins at `sorted.length` and the condition is `<`.

### The One in the Library

`Arrays.binarySearch` has two surprises:

- **Repeated values**: in `{1, 3, 3, 3, 7}`, looking for 3 returned position 2, and not the first. The documentation does not promise which one.
- **Out of order**: in `{5, 1, 4, 2, 3}`, looking for 5 returned `-6`, "does not exist". Without an exception.

When it does not find it, it returns `-(position) - 1`: the place where it would enter.

### Without Any Array

The idea is useful for any question that goes from **no** to **yes** only once:

| Question | No... yes |
|---|---|
| From which version does the test fail? | passes, passes, **fails**, fails |
| Smallest number of servers that supports the peak? | no, no, **yes**, yes |
| Smallest speed that arrives on time? | no, **yes**, yes |

Change `sorted[mid] < target` to your question. Each test may take minutes, and with 1,000 options you do 10.

## Trade-offs

- **Sorting costs.** For a single search, going one by one is cheaper than sorting before.
- **If you only want "is it there?"**, a `HashSet` is usually faster. Binary search wins with ranges, neighbors and less memory.
- **Inserting in a sorted array** pushes all the others. If the data change all the time, use a `TreeMap`.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 1.1 "Basic Programming Model", pp. 8-9 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 2 "Getting Started", Exercise 2.3-6, p. 45 — book
- [Arrays.binarySearch — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html#binarySearch(int%5B%5D,int)) — doc
