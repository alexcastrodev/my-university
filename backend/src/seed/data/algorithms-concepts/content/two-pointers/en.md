---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A list in order, with 200 thousand numbers. Are there two that add up to a certain value? When there are none, the code has to look at everything. Measured in Java 25:

| How | 50 thousand | 200 thousand |
|---|---|---|
| Two loops, testing all pairs | 249 ms | **4,000 ms** |
| Binary search for each number | 1.8 ms | 7.1 ms |
| `HashMap` | 2.0 ms | 12.7 ms |
| Two pointers | 0.04 ms | **0.16 ms** |

Two pointers are two positions that walk through the list. Each step discards a number for good, so there are at most n steps.

This lesson shows why discarding is safe, and three ways to use the idea.

## Use Cases

- Finding pairs in a list in order.
- Joining two lists in order, as [mergesort](mergesort) does.
- Removing repeated items without creating another list.
- Discovering if a linked list goes around in a circle.

## Deep Dive

### One at each end

```java
static int[] pairWithSum(int[] a, int target) {   // a is in ascending order
    int lo = 0, hi = a.length - 1;
    while (lo < hi) {
        long sum = (long) a[lo] + a[hi];
        if (sum == target) return new int[] {lo, hi};
        if (sum < target) lo++;   // a[lo] is too small even with the largest one
        else hi--;                // a[hi] is too large even with the smallest one
    }
    return null;
}
```

Look for 18 in `[2, 7, 11, 15]`:

| `lo` | `hi` | Sum | What to do |
|---|---|---|---|
| 2 | 15 | 17 | Too small: move `lo` |
| 7 | 15 | 22 | Too large: move `hi` |
| 7 | 11 | 18 | Found |

### Why it is safe to discard

In the first step, 2 + 15 is too small. The 15 is the **largest** one available. So the 2 does not work with anyone, and can go without more tests. In the second, the 7 is the smallest one available, and even so 7 + 15 is too large. So the 15 can go.

This reasoning is what makes the algorithm correct. In a new problem, ask: **what does this step prove about the item I am discarding?** If there is no answer, two pointers do not work there.

### If the list is not in order

With `[5, 1, 4]` and target 5, the answer is 1 + 4. The code answers that there is none. There is no exception and no warning: it is just wrong.

To sort first costs n × log n, and it is still far better than two loops. But, if you need the original positions, the `HashMap` is simpler.

### One reads, the other writes

Both can start on the same side. Here one pointer reads everything, and the other marks where to write the next good item:

```java
static int removeRepeated(int[] a) {   // a is in ascending order
    int write = 0;
    for (int read = 0; read < a.length; read++)
        if (write == 0 || a[read] != a[write - 1]) a[write++] = a[read];
    return write;   // the answer is in a[0] .. a[write - 1]
}
```

`[1, 1, 2, 2, 2, 3]` becomes `[1, 2, 3]` at the start of the same array, and the method returns 3. No other list was created. It works to filter anything: only the condition changes.

### One slow, the other fast

Does a linked list end, or does it go back to a previous item? One pointer walks 1 step, the other 2. If there is an end, the fast one gets there. If there is a circle, the fast one catches the slow one, because the distance between them falls by 1 in each step.

```java
static boolean hasCycle(Node head) {
    Node slow = head, fast = head;
    while (fast != null && fast.next != null) {
        slow = slow.next;
        fast = fast.next.next;
        if (slow == fast) return true;
    }
    return false;
}
```

With 5 million items, compared with storing the ones already visited:

| How | Time | Extra memory |
|---|---|---|
| Set of visited items | 995 ms | 69 MB |
| Slow and fast | **14 ms** | none |

## Trade-offs

- **It needs an order**: or some other property that lets you discard. Without it, use a `HashMap`.
- **Overflow**: with `int`, 2 billion + 2 billion gives -294,967,296, and the pointer moves to the wrong side. That is why the code adds with `long`.
- **All pairs, not only one**: when you find one, move the two pointers and continue. With repeated values, decide if you want to skip them.
- **Three numbers**: fix one, and use two pointers in the rest. It is n², which is still far better than n³.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 2.2 "Mergesort," the `merge()` method — the two-pointer technique fully spelled out as the core of merging two sorted arrays — book
- Donald E. Knuth, *The Art of Computer Programming, Volume 2: Seminumerical Algorithms*, 3rd Edition (Addison-Wesley, 1997) — Section 3.1, Exercise 6 credits the cycle-detection algorithm popularized as "tortoise and hare" — book
