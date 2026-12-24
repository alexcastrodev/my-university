---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A map in order, with 1 million keys, used by several threads (80% reads and 20% writes). Millions of operations per second, in Java 25:

| Threads | `TreeMap` with a lock | `ConcurrentSkipListMap` |
|---|---|---|
| 1 | **2.8** | 1.7 |
| 2 | 1.3 | 3.0 |
| 4 | 1.2 | **5.8** |

With one thread, the tree wins. With several, they wait for each other, and it gets **worse**. The **skip list** grows with the threads.

It is a linked list with shortcuts. Who decides where the shortcuts go is a coin.

This lesson shows how to search, how to add, and why luck is enough.

## Use Cases

- `ConcurrentSkipListMap` and `ConcurrentSkipListSet`, in Java.
- The sorted sets of Redis, and the in-memory part of databases such as RocksDB.

## Deep Dive

### Express trains

In a common linked list, to reach the end you go through all the items. Now add lines that stop at fewer stations:

```
level 3:  3 ----------------------> 21
level 2:  3 ------> 9 ------------> 21 ------> 26
level 1:  3 -> 6 -> 9 -> 12 -> 19 -> 21 -> 25 -> 26
```

To find the 25, start at the top:

1. Level 3: go to 3, then to 21. After it there is nothing. Go down.
2. Level 2: the next is 26, which passes 25. Go down.
3. Level 1: the next is 25. Found.

The rule is: **go right while you do not pass; if you would pass, go down**.

### The coin

Which items have a shortcut? Keeping exactly half on each level would need rearranging everything with each new item. The idea of William Pugh, from 1990: **toss a coin**. Every item is on level 1. If it comes up heads, it is also on level 2. Heads again, level 3. Tails, stop.

On average, half of the items reach level 2, a quarter reach level 3, and so on. Nobody rearranges anything.

```java
static class SkipList {
    static class Node {
        final int key;
        final Node[] next;
        Node(int key, int levels) { this.key = key; next = new Node[levels]; }
    }
    static final int MAX = 32;
    final Node head = new Node(Integer.MIN_VALUE, MAX);

    boolean contains(int key) {
        Node n = head;
        for (int level = MAX - 1; level >= 0; level--)
            while (n.next[level] != null && n.next[level].key < key) n = n.next[level];
        n = n.next[0];
        return n != null && n.key == key;
    }

    boolean add(int key) {
        Node[] before = new Node[MAX];
        Node n = head;
        for (int level = MAX - 1; level >= 0; level--) {
            while (n.next[level] != null && n.next[level].key < key) n = n.next[level];
            before[level] = n;               // where we went down
        }
        if (n.next[0] != null && n.next[0].key == key) return false;

        int levels = 1;
        while (levels < MAX && ThreadLocalRandom.current().nextBoolean()) levels++;   // the coin
        Node added = new Node(key, levels);
        for (int level = 0; level < levels; level++) {
            added.next[level] = before[level].next[level];
            before[level].next[level] = added;
        }
        return true;
    }
}
```

To add, the search stores where it went down on each level. The new item enters right after these points. Only its neighbors change, and that is why several threads can work at the same time in different parts. (This code is for one thread. The JDK version makes each change with an atomic operation.)

### Does the coin work?

With 1 million keys:

| | Expected | Measured |
|---|---|---|
| Items only on level 1 | 500,000 | 499,000 |
| Links per item | 2 | 2.002 |
| Highest level | about 20 | 19 |
| Steps per search | about 40 | 38 |

With so many tosses, luck becomes almost a certainty. There is no order of arrival that is bad, because the coin does not look at the key.

## Trade-offs

- **With one thread, a tree is faster**: reading 1 million keys took 391 ms with `TreeMap` and 817 ms with `ConcurrentSkipListMap`. Each step of the skip list may be far away in memory.
- **There is no guarantee, only a probability**: a very bad sequence of coins is possible, but with many items it practically never happens.
- **`size()` walks through everything** in `ConcurrentSkipListMap`. Do not call it in a loop.
- **If you do not need order**: `ConcurrentHashMap` is the first choice.
- **Fewer shortcuts**: with a chance of 1/4 instead of 1/2, there are 1.33 links per item instead of 2, with a few more steps. Redis does it this way.

## Documentation Links

- [William Pugh, "Skip Lists: A Probabilistic Alternative to Balanced Trees," *Communications of the ACM*, Vol. 33, No. 6 (June 1990), pp. 668–676](https://dl.acm.org/doi/10.1145/78973.78977) — doc
- [Skip Lists: A Probabilistic Alternative to Balanced Trees — free-hosted copy of Pugh's original paper (cs.umd.edu)](https://ftp.cs.umd.edu/pub/skipLists/skiplists.pdf) — doc
- [Skip list — Wikipedia](https://en.wikipedia.org/wiki/Skip_list) — doc
