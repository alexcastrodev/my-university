---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have 100 thousand items and always need the **smallest**, one after another, until there are none left. Measured in Java 25:

| How | Time |
|---|---|
| Scanning the list each time | 2,533 ms |
| Heap (`PriorityQueue`) | **15 ms** |

A **heap** does not keep everything in order. It guarantees only one thing: the smallest is at the top. That costs much less, and it is often all you need.

This lesson shows how it works inside, how to use it to sort, and the traps of `PriorityQueue`.

## Use Cases

- A queue in which the most urgent goes first.
- Finding the shortest path, with [Dijkstra](dijkstra-shortest-paths).
- The 100 largest among millions, with little memory.
- Joining many files that are already in order.

## Deep Dive

### A tree inside an array

The rule: each **parent** is smaller than or equal to its children. Nothing is said about brothers.

```mermaid
graph TD
  A["1 (position 0)"] --> B["2 (1)"]
  A --> C["4 (2)"]
  B --> D["5 (3)"]
  B --> E["3 (4)"]
```

The tree is filled level by level, without holes. So there is no need for links between nodes: a calculation gives the position.

- children of `i`: `2i + 1` and `2i + 2`;
- parent of `i`: `(i - 1) / 2`.

### Add and remove

**Add**: put it at the end, and let it go up while it is smaller than its parent. **Remove the smallest**: take the top, bring the last one to its place, and let it go down, always to the side of the smaller child.

```java
static class MinHeap {
    int[] a = new int[16];
    int size;

    void add(int x) {
        if (size == a.length) a = Arrays.copyOf(a, size * 2);
        int i = size++;
        while (i > 0 && a[(i - 1) / 2] > x) {   // the parent is larger: it comes down
            a[i] = a[(i - 1) / 2];
            i = (i - 1) / 2;
        }
        a[i] = x;
    }

    int removeMin() {
        if (size == 0) throw new NoSuchElementException();
        int min = a[0], x = a[--size], i = 0;
        while (2 * i + 1 < size) {
            int child = 2 * i + 1;
            if (child + 1 < size && a[child + 1] < a[child]) child++;   // the smaller child
            if (a[child] >= x) break;
            a[i] = a[child];
            i = child;
        }
        a[i] = x;
        return min;
    }
}
```

Each operation walks at most one path from the top to the bottom. With 1 million items, that is 20 levels.

### Building it at once is cheaper

There are two ways to turn a list into a heap. With 1 million items, from the largest to the smallest:

| How | Comparisons |
|---|---|
| Adding one by one | 17,951,445 |
| Building at once | **1,999,974** |

Adding one by one, half of the items enter on the last level and can go up all 20. Building at once, each parent goes down, from the last to the first. Half of the items have no children and do nothing. A quarter go down at most 1 level. Few of them go far, and the total is proportional to n.

In Java, `new PriorityQueue<>(list)` builds at once. The method `addAll`, in the same test, made the same 17,951,445 comparisons as adding one by one.

### Heapsort

With the **largest** at the top, sort without another array: exchange the top with the last one, reduce the heap, and let the new top go down.

```java
static void heapsort(int[] a) {
    int n = a.length;
    for (int i = n / 2 - 1; i >= 0; i--) sink(a, i, n);   // build the heap, largest on top
    for (int end = n - 1; end > 0; end--) {
        int max = a[0];
        a[0] = a[end];
        a[end] = max;          // the largest goes to its final place
        sink(a, 0, end);
    }
}

static void sink(int[] a, int i, int size) {
    int x = a[i];
    while (2 * i + 1 < size) {
        int child = 2 * i + 1;
        if (child + 1 < size && a[child + 1] > a[child]) child++;
        if (a[child] <= x) break;
        a[i] = a[child];
        i = child;
    }
    a[i] = x;
}
```

```viz
type: moves
mark 2 | First, build the heap, from the last parent to the first.
swap 1 3 | 1 is smaller than its child 5: it goes down.
swap 0 2 | 3 is smaller than its child 6: it goes down.
swap 2 5 | 3 is smaller than its child 4: it goes down.
mark 0 | The heap is ready: the largest, 6, is at the start.
swap 0 5 | 6 goes to its final place.
swap 0 1 | 3 is smaller than its child 5: it goes down.
swap 0 4 | 5 goes to its final place.
swap 0 2 | 2 is smaller than its child 4: it goes down.
swap 0 3 | 4 goes to its final place.
swap 0 1 | 1 is smaller than its child 3: it goes down.
swap 0 2 | 3 goes to its final place.
swap 0 1 | 2 goes to its final place.
mark 0 | Everything is in order.
---
3
1
6
5
2
4
```

It is always n × log n, without a bad case and without extra memory. But, with 10 million numbers, it took **1,342 ms**, and `Arrays.sort`, 539 ms. The heap jumps to distant positions of the array, and the processor cache helps little. That is why it is used more as a safety net, when [quicksort](quicksort) starts to go badly.

### Traps of PriorityQueue

- **Going through it does not give the order**: a queue with 5, 1, 4, 2, 3 appears as `[1, 2, 4, 5, 3]`. Only `poll` gives the order.
- **Do not change the priority of an item inside it**: I changed an item from 5 to 0, and `poll` gave the 1. The heap does not know that something changed. Remove, change, and add again.
- **`remove(item)` and `contains` are slow**: they scan everything.
- **Ties have no order**: if the first to arrive must go first, include a number of arrival in the comparison.

## Trade-offs

- **Only the smallest is fast**: to find any other one, use a [tree](red-black-trees) or a [hash table](hash-tables-chaining-and-open-addressing).
- **Smallest or largest, not both**: `PriorityQueue` starts with the smallest. For the largest, use `Comparator.reverseOrder()`.
- **Several threads**: use `PriorityBlockingQueue`.
- **All the items at once**: if they are all there and you want them all in order, just sort.

## Documentation Links

- [Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 2.4 "Priority Queues", pp. 308-327](https://algs4.cs.princeton.edu/24pq/) — book
- [Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 6 "Heapsort", pp. 161-181](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — book
- [PriorityQueue — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/PriorityQueue.html) — doc
