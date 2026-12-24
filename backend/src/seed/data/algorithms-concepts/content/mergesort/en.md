---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Joining two lists **already sorted** is easy: look at the first of each one, take the smaller, repeat. Mergesort only does this. It divides until pieces of one item, which are always sorted, and joins them back.

There is no bad case. Whatever the data, it divides in half, and there are `log n` levels with `n` of work: always O(n log n).

Java uses a version of it, *TimSort*, to sort objects. I counted the comparisons with 1 million:

| The list was | Comparisons |
|---|---|
| Shuffled | 18,640,617 |
| Already in order | **999,999** |
| In order, with 1,000 new ones at the end | 1,027,972 |

## Use Cases

- `List.sort`, `Collections.sort` and `Arrays.sort` of objects.
- Data that do not fit in memory: sort pieces, save them, and join the files.
- Joining results already sorted that came from several servers.
- Databases: joining two sorted tables (*merge join*).

## Deep Dive

### Dividing and Joining

```mermaid
flowchart TB
    A["5 2 8 1"] --> B["5 2"]
    A --> C["8 1"]
    B --> D["5"]
    B --> E["2"]
    C --> F["8"]
    C --> G["1"]
    D --> H["2 5"]
    E --> H
    F --> I["1 8"]
    G --> I
    H --> J["1 2 5 8"]
    I --> J
```

```java
static void mergeSort(int[] a, int[] copy, int from, int to) {
    if (to - from < 2) return;
    int mid = (from + to) >>> 1;
    mergeSort(a, copy, from, mid);
    mergeSort(a, copy, mid, to);

    System.arraycopy(a, from, copy, from, to - from);
    int left = from, right = mid;
    for (int k = from; k < to; k++) {
        boolean takeLeft = right == to || (left < mid && copy[left] <= copy[right]);
        a[k] = takeLeft ? copy[left++] : copy[right++];
    }
}
```

Call it with `mergeSort(a, new int[a.length], 0, a.length)`. The second array is created **once**, and not in each call.

### The Join, Step by Step

Joining `2 5` with `1 8`:

| Left | Right | Takes |
|---|---|---|
| **2** 5 | **1** 8 | 1 |
| **2** 5 | **8** | 2 |
| **5** | **8** | 5 |
| | **8** | 8, without comparing |

Four items, three comparisons. Joining `n` items costs less than `n` comparisons.

### Equal Items Keep Their Order

Look at the `<=` in the code: in a tie, it takes from the **left**, which came first. The sort is therefore **stable**. If you sort the orders by date and then by customer, the orders of each customer remain by date.

With `<`, it would still sort, and this guarantee would disappear without any error. In Java, the guarantee is in the documentation of `List.sort`, and you can count on it.

### Why Java Uses It for Objects

- Comparing objects is expensive (strings, your `Comparator`), and mergesort makes few comparisons, close to the minimum possible.
- With objects, being stable makes a difference. With `int`, two equal ones are identical.

TimSort adds a good idea: real data usually have **pieces already in order**. It finds these pieces and only joins them. This is why the list in order cost `n - 1` comparisons.

### Larger Than the Memory

To sort 100 GB with 4 GB of memory: read 4 GB, sort and save, 25 times. Then open the 25 files and take the smallest of the beginnings, with a `PriorityQueue`. Each file is read from the beginning to the end, which is what disks do best. PostgreSQL does this when the `ORDER BY` does not fit in `work_mem`.

## Trade-offs

- **It needs another array** of the same size.
- **Always O(n log n)**, without luck and without a bad case.
- **With numbers in memory, [quicksort](quicksort) is faster**: 314 ms against 419 ms for 5 million.
- **In parallel, it divides well**: `Arrays.parallelSort` uses the idea, and is only worth it for many thousands of items.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 2.2 "Mergesort", pp. 270-287 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 2 "Getting Started", Section 2.3, pp. 34-40 — book
- [Princeton Algorithms, 4th Ed. — Mergesort (companion site)](https://algs4.cs.princeton.edu/22mergesort/) — doc
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
