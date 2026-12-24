---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A quicksort that always chooses the **first** item as the pivot, with 10 thousand numbers:

| The numbers were | Comparisons |
|---|---|
| Shuffled | 164,482 |
| **Already in order** | **49,995,000** |

The easiest input is the worst. With 200 thousand in order, the program ended with `StackOverflowError`. And a list already in order is the most common one in real life.

Quicksort chooses an item (the **pivot**), puts the smaller ones before and the larger ones after, and repeats on each side. Done well, it is among the fastest that exist.

## Use Cases

- Sorting numbers in memory: `Arrays.sort` of `int[]` uses a quicksort with two pivots.
- Finding the 10 largest without sorting everything: [quickselect](quickselect-and-order-statistics) uses the same division.
- Interviews: writing the division without errors.

## Deep Dive

### The Division in Three Parts

```java
static void quicksort(int[] a, int lo, int hi) {
    if (lo >= hi) return;
    int pivot = a[ThreadLocalRandom.current().nextInt(lo, hi + 1)];
    int less = lo, i = lo, greater = hi;
    while (i <= greater) {
        if (a[i] < pivot) swap(a, less++, i++);
        else if (a[i] > pivot) swap(a, i, greater--);
        else i++;
    }
    quicksort(a, lo, less - 1);
    quicksort(a, greater + 1, hi);
}

static void swap(int[] a, int i, int j) {
    int t = a[i];
    a[i] = a[j];
    a[j] = t;
}
```

Watch one division, with the pivot 5:

```viz
type: moves
mark 0 | The pivot is 5. Smaller ones go to the start, larger ones to the end.
mark 0 | Equal to the pivot: leave it in the middle.
swap 0 1 | 2 is smaller than 5: it goes to the start.
swap 2 6 | 8 is larger than 5: it goes to the end. Check the one that came.
swap 1 2 | 3 is smaller than 5: it goes to the start.
mark 3 | Equal to the pivot: leave it in the middle.
swap 2 4 | 1 is smaller than 5: it goes to the start.
mark 5 | 9 is larger, and is already at the end.
mark 3 | Every 5 is in its final place. Now repeat on each side.
---
5
2
8
5
1
9
3
```

When an item goes to the end, `i` **does not advance**: the one that came from there has not been examined yet. This is the most common error.

### Why Draw the Pivot

With a good pivot, each side has close to half, and there are about `log n` levels. With the smallest of all, one side is empty and the other has everything: `n` levels, and O(n²).

| Choice | Danger |
|---|---|
| First or last | data already in order |
| Middle | whoever knows the code can create a bad list |
| **Drawn** | none in practice |

With the draw, no input is bad. Only the luck could be, and with large lists the chance is ridiculous.

### Why Three Parts

100 thousand numbers, but with only three different values (such as an order status):

| Division | |
|---|---|
| In two (`<` and the rest) | **1.67 billion** comparisons |
| In three (`<`, `=`, `>`) | sorted in 0.4 ms |

In two parts, all the items equal to the pivot fall on the same side, and the division almost does not divide. In three, they are ready at once.

### Compared

Random numbers, in Java 25:

| | 100 thousand | 5 million |
|---|---|---|
| Quicksort (this one, with insertion for pieces under 20) | 4.6 ms | 314 ms |
| Mergesort | 6.2 ms | 419 ms |
| `Arrays.sort` | 3.9 ms | 260 ms |

It beats mergesort, with the same O(n log n), because it does not copy to another array and goes through memory in order.

## Trade-offs

- **Without a second array**, only the stack of the calls.
- **It is not stable**: two orders with the same date can change order between them. That is why Java uses another algorithm for objects, [mergesort](mergesort).
- **The worst case exists.** If somebody can choose the data and the pivot is predictable, it is a way of attacking. Real libraries change to heapsort when the depth grows too much.
- **In your work, call `Arrays.sort`.** Write one to understand the division, which appears in many other problems.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 2.3 "Quicksort", pp. 288-307 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 7 "Quicksort", pp. 182-204 — book
- [Princeton Algorithms, 4th Ed. — Quicksort (companion site)](https://algs4.cs.princeton.edu/23quicksort/) — doc
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
