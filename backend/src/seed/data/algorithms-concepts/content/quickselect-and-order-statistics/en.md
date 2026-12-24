---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

What is the median of 10 million numbers? Measured in Java 25:

| How | Time |
|---|---|
| `Arrays.sort`, then take the middle one | 539 ms |
| Quickselect | **59 ms** |

Sorting answers a much bigger question: the place of **every** number. We asked for only one. Quickselect uses the division step of [quicksort](quicksort), and then ignores the side where the answer cannot be.

This lesson shows how it works, when a heap is better, and how to protect yourself from the bad case.

## Use Cases

- The median, or the 95th percentile, of a list of response times.
- Finding the cutoff score of the best 10%.
- Choosing a good point to split data in half, as some search trees do.

## Deep Dive

### Divide, and keep only one side

Choose an item, the **pivot**. Put the smaller ones on the left and the larger ones on the right. Now you know where the position you want is:

- on the left: forget the right;
- on the right: forget the left;
- between the two: it is the pivot, and you are done.

```java
static int select(int[] a, int k) {
    var random = ThreadLocalRandom.current();
    int lo = 0, hi = a.length - 1;
    while (lo < hi) {
        int pivot = a[random.nextInt(lo, hi + 1)];
        int i = lo, j = hi;
        while (i <= j) {
            while (a[i] < pivot) i++;
            while (a[j] > pivot) j--;
            if (i <= j) {
                int t = a[i]; a[i] = a[j]; a[j] = t;
                i++; j--;
            }
        }
        if (k <= j) hi = j;        // k is on the left
        else if (k >= i) lo = i;   // k is on the right
        else return a[k];          // k is between the two: it is the pivot
    }
    return a[k];
}
```

`k` starts at 0: the smallest is `k = 0`, and the median of 9 numbers is `k = 4`.

### Watch it

The fifth smallest of 9 numbers. In this drawing, the pivot is the middle one, to make it easy to follow. In the code, it is drawn.

```viz
type: moves
mark 4 | Positions 0 to 8. The pivot is 1.
swap 0 4 | 7 goes to the right part, and 1 to the left part.
mark 4 | Position 4 is on the right. Forget everything before position 1.
mark 4 | Positions 1 to 8. The pivot is 7.
swap 2 8 | 9 goes to the right part, and 5 to the left part.
swap 4 7 | 7 goes to the right part, and 6 to the left part.
swap 5 6 | 8 goes to the right part, and 3 to the left part.
mark 4 | Position 4 is on the left. Forget everything after position 5.
mark 3 | Positions 1 to 5. The pivot is 4.
swap 2 5 | 5 goes to the right part, and 3 to the left part.
mark 4 | Position 4 is on the right. Forget everything before position 4.
mark 4 | Positions 4 to 5. The pivot is 6.
swap 4 5 | 6 goes to the right part, and 5 to the left part.
mark 4 | Position 4 is on the left. Forget everything after position 4.
mark 4 | The answer is 5. The others were never put in order.
---
7
2
9
4
1
8
3
6
5
```

### Why it is linear

Suppose that each division throws away half. The work is n + n/2 + n/4 + n/8 and so on. That sum never reaches 2n. Quicksort needs to go down both sides, so it does about n in **each** level, and there are log n levels.

In practice the division is not exactly in half. With 100 thousand numbers, the median took 349 thousand comparisons on average, about 3.5 per number.

### The bad case

If the pivot is always the smallest one, each division throws away a single item. It happens when the code uses the first item as the pivot and the list is already in order. For the median of 100 thousand numbers:

| Pivot | List | Comparisons |
|---|---|---|
| First item | Shuffled | 473 thousand |
| First item | In order | **3.75 billion** |
| Drawn | In order | 349 thousand on average, 718 thousand in the worst of 200 runs |

Drawing the pivot does not remove the bad case. It makes it depend on luck, and not on the data. Nobody can prepare a list that is always bad.

### A guarantee, for a price

There is a way to choose the pivot that **never** goes wrong, called **median of medians**:

1. Separate the numbers into groups of 5, and take the median of each group.
2. Find the median of these medians, with the same algorithm.
3. Use it as the pivot. It always leaves at least about 30% of the numbers on each side.

The worst case becomes linear. The price is the extra work: 183 ms in the same test, against 59 ms with the drawn pivot. That is why it is rare to use it from the start. Some libraries begin with the fast way, and change to this one if the divisions go badly.

### The 100 largest: use a heap

To find the 100 largest of 10 million, a `PriorityQueue` with 100 places took **14 ms**, and quickselect, 35 ms. Almost every number is smaller than the smallest of the 100, and is discarded with one comparison.

The [heap](binary-heaps-and-heapsort) also does not change the list, does not need all the data in memory, and works with data that keeps arriving.

## Trade-offs

- **One answer or many**: for 1 or 2 positions, quickselect. If you will ask for many different positions, sort once.
- **It changes the list**: the items change places. Work on a copy if the order matters. The time of the copy is not in the measurements above.
- **It is not in the JDK**: there is no ready method. For small lists, sort and take the position: it is one line, and has no errors to find.
- **Data that does not fit in memory**: neither one. Approximate summaries, such as t-digest, give percentiles with little memory and a small error.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 2.5 "Applications" (following priority queues), `select()`, pp. 346-347 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 9 "Medians and Order Statistics", Sections 9.1-9.3, pp. 229-241 — book
- [Princeton Algorithms, 4th Ed. — Quicksort (companion site, partitioning reference)](https://algs4.cs.princeton.edu/23quicksort/) — doc
- [PriorityQueue — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/PriorityQueue.html) — doc
