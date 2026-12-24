---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

100 thousand numbers, in Java 25:

| | Shuffled | Almost in order |
|---|---|---|
| Insertion | 1,111 ms | **0.07 ms** |
| Selection | 1,323 ms | 1,285 ms |
| Shellsort | 8.2 ms | 0.64 ms |
| `Arrays.sort` | **3.9 ms** | 1.13 ms |

In the second column, 100 pairs were out of place, 5 positions from the right one. Insertion went from the penultimate to the first place, and beat the library by 16 times.

There is no "slow algorithm" without saying **with what data**.

## Use Cases

- Understanding how the fast ones work inside: small pieces are sorted by insertion.
- Keeping a small list always in order while items arrive.
- Learning to analyze code: they are short and very different.

## Deep Dive

### Insertion: Like Cards in the Hand

Take the next card and push the larger ones until finding its place.

```java
static void insertionSort(int[] a) {
    for (int i = 1; i < a.length; i++) {
        int value = a[i];
        int j = i - 1;
        while (j >= 0 && a[j] > value) {
            a[j + 1] = a[j];
            j--;
        }
        a[j + 1] = value;
    }
}
```

```viz
type: moves
mark 1 | Take the 2. The ones on the left are already in order.
swap 0 1 | 4 is larger: it moves to the right.
mark 2 | Take the 7. The ones on the left are already in order.
mark 3 | Take the 1. The ones on the left are already in order.
swap 2 3 | 7 is larger: it moves to the right.
swap 1 2 | 4 is larger: it moves to the right.
swap 0 1 | 2 is larger: it moves to the right.
mark 4 | Take the 5. The ones on the left are already in order.
swap 3 4 | 7 is larger: it moves to the right.
mark 5 | Take the 3. The ones on the left are already in order.
swap 4 5 | 7 is larger: it moves to the right.
swap 3 4 | 5 is larger: it moves to the right.
swap 2 3 | 4 is larger: it moves to the right.
---
4
2
7
1
5
3
```

If the item is already in place, the inner loop does not run even once. This is why an ordered list costs `n`, and a reversed one costs `n²`. More precisely: the cost is the number of **inversions**, pairs out of order.

### Selection: Find the Smallest

Find the smallest of all, put it first. Find the smallest of the rest, put it second. It always goes through everything that is missing, and does not notice that the list was already in order: 1,285 ms against 1,323 ms.

It has one virtue: at most `n` swaps. It is useful when writing is very expensive, which is rare today.

### Bubble Sort

It compares neighbors and swaps them, many times. It loses to insertion in practically everything. It is famous because it is easy to explain, and not because it is useful.

### Shellsort: Jumping Before

The weakness of insertion is moving **one position at a time**. Shellsort first sorts items that are far apart (every 1,000, for example), then closer ones, and ends with a normal insertion, with the list almost in order.

The first steps use large jumps, and the last one receives the best case. It was 135 times faster than insertion, with a few more lines, without recursion and without a second array. It is used in small devices.

### Where Insertion Wins

Time to sort **one** small array:

| Items | Insertion | Mergesort | `Arrays.sort` |
|---|---|---|---|
| 8 | **48 ns** | 94 ns | 92 ns |
| 32 | **253 ns** | 574 ns | 290 ns |
| 128 | **1,443 ns** | 3,157 ns | 1,837 ns |

It does not call functions, does not create arrays and walks through neighboring memory. The real sorts divide with a sophisticated algorithm and, when the piece has a few dozen, finish with insertion.

## Trade-offs

- **Insertion**: excellent with few items or almost in order, stable, and terrible with many shuffled ones.
- **Selection**: few swaps, and always slow.
- **Shellsort**: simple and reasonable, and not stable.
- **At work, use `List.sort`.** If the list is always almost in order, it already takes advantage of this: see [mergesort](mergesort).

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 2.1 "Elementary Sorts", pp. 244-265 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 2.1 "Insertion sort", pp. 17-24 — book
- [Princeton Algorithms, 4th Ed. — Elementary Sorts (companion site)](https://algs4.cs.princeton.edu/21elementary/) — doc
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
