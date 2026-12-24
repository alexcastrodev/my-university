---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Ten million grades, from 0 to 100, to put in order. Measured in Java 25:

| How | Time |
|---|---|
| `Arrays.sort` | 163 ms |
| Counting sort | **19 ms** |

There are 10 million items, but only 101 different values. It is enough to count how many of each value there are. No item is compared with another.

This lesson shows how to count, how to sort large numbers with the same idea, and when this goes very wrong.

## Use Cases

- Grades, ages, days of the year, status codes: whole numbers in a small range.
- Sorting large numbers in parts, with radix sort.
- Grouping items by category, keeping the order inside each one.

## Deep Dive

### Three passes

```java
static int[] countingSort(int[] a, int max) {
    int[] end = new int[max + 1];
    for (int x : a) end[x]++;                              // how many of each value
    for (int v = 1; v <= max; v++) end[v] += end[v - 1];   // where each value ends
    int[] out = new int[a.length];
    for (int i = a.length - 1; i >= 0; i--) out[--end[a[i]]] = a[i];
    return out;
}
```

With `[2, 5, 3, 0, 2, 3, 0, 3]`:

| Value | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| How many there are | 2 | 0 | 2 | 3 | 0 | 1 |
| Where each one ends | 2 | 2 | 4 | 7 | 7 | 8 |

The second line, added up from left to right, gives the third. The 3s end at 7, so they are in positions 4, 5 and 6. The last pass puts each item in its place: `[0, 0, 2, 2, 3, 3, 3, 5]`.

If the item is only a number, you could just write 2 zeros, 2 twos, and so on. The third pass matters when each number brings something with it, such as the name of the student.

### Why it beats the limit

Sorting **by comparing** needs, in the worst case, about n × log n comparisons. No clever idea escapes this. Counting sort does not compare: it uses the value as an address in the array. The limit does not apply to it.

The cost is **n + k**, where k is the size of the range. If k is about n or less, it is linear.

### When it goes wrong

Now 10 thousand numbers, from 0 to 100 million:

| How | Time | Extra memory |
|---|---|---|
| `Arrays.sort` | **0.21 ms** | almost none |
| Counting sort | 79 ms | **400 MB** |

It is about 370 times slower. The code walks through 100 million counters to sort 10 thousand items. Before using it, look at the range, not only at how many items there are.

### Large numbers: one part at a time

An `int` has 4 bytes. Each byte goes from 0 to 255, a small range. So sort by the last byte, then by the third, the second, and the first. This is **radix sort**:

```java
static int[] radixSort(int[] a) {   // keys must be zero or more
    int[] from = a.clone(), to = new int[a.length];
    for (int shift = 0; shift < 32; shift += 8) {
        int[] end = new int[256];
        for (int x : from) end[(x >>> shift) & 255]++;
        for (int v = 1; v < 256; v++) end[v] += end[v - 1];
        for (int i = from.length - 1; i >= 0; i--)
            to[--end[(from[i] >>> shift) & 255]] = from[i];
        int[] t = from; from = to; to = t;
    }
    return from;
}
```

With 10 million random numbers from 0 to 2 billion, it took **89 ms**, against 537 ms with `Arrays.sort`.

### Equal items must keep their order

After sorting by the last byte, the second pass cannot destroy that order. Two items with the same byte must leave in the same order in which they came in. A sort that does this is **stable**.

That is why the last loop goes **from the end to the start**. Each value fills its places from the last to the first, so the last item must be the first to be placed. I changed the loop to go from the start to the end: each pass still sorted by its byte, but radix sort gave a **wrong** list.

## Trade-offs

- **Only for whole numbers in a known range**: a value out of the range causes an exception. A negative one too. Subtract the minimum before, and add it back later.
- **Radix sort and negatives**: with `[3, -1, 2]`, the code above gives `[2, 3, -1]`. The sign is in the first bit, and makes the number look large. Flip that bit before and after.
- **It needs another array of the same size**: `Arrays.sort` uses much less.
- **Start with `Arrays.sort`**: it works for any range. Change only when the sort is really what takes the time.

## Documentation Links

- [Introduction to Algorithms, 4th Edition — Cormen, Leiserson, Rivest, Stein](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Section 8.2 "Counting sort", pp. 209-211 — doc
