---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have 4 processors. Will the program be 4 times faster? It depends on how you divide. I made a calculation for each one of 20 million numbers, in Java 25:

| How | Time |
|---|---|
| One thread | 113 ms |
| 4 threads, pieces of 100 thousand | **27 ms** |
| 4 threads, pieces of 10 | 39 ms |
| 4 threads, pieces of 1 | **185 ms** |

Dividing up to the end was **slower** than not dividing. This lesson shows two numbers that say, beforehand, how much you can gain: the **work** and the **span**.

## Use Cases

- Deciding if it is worth using `parallelStream`.
- Understanding why more machines did not make it faster.
- Dividing a large calculation with `ForkJoinPool`.

## Deep Dive

### Work and span

- **Work**: the total of everything that needs to be done. It is the time with one processor.
- **Span**: the longest chain of things that need to wait for one another. It is the time with **infinite** processors.

To cook a dinner: the work is adding up all the recipes. The span is the slowest dish, from beginning to end. With 50 cooks, the cake still needs 40 minutes in the oven.

```mermaid
graph TD
  A["divide"] --> B["left half"]
  A --> C["right half"]
  B --> D["add the two"]
  C --> D
```

### How much you can gain

With `P` processors, the time is never less than:

- `work / P`: even dividing perfectly;
- `span`: even with infinite processors.

`work / span` is the **parallelism**: from this number of processors on, buying more is useless.

An example: if 10% of the program has to be done in a line, the maximum gain is **10 times**, with a thousand processors. This is Amdahl's law. That is why it is worth looking first at the part that does not divide.

### Divide and join

```java
class SumTask extends RecursiveTask<Long> {
    private final int[] data;
    private final int from, to, limit;

    SumTask(int[] data, int from, int to, int limit) {
        this.data = data; this.from = from; this.to = to; this.limit = limit;
    }

    @Override protected Long compute() {
        if (to - from <= limit) {                  // small: do it here
            long sum = 0;
            for (int i = from; i < to; i++) sum += work(data[i]);
            return sum;
        }
        int middle = (from + to) >>> 1;
        var left = new SumTask(data, from, middle, limit);
        left.fork();                               // someone else can do the left half
        long right = new SumTask(data, middle, to, limit).compute();
        return right + left.join();
    }

    static long work(int x) {                      // some calculation for each item
        long h = x;
        for (int i = 0; i < 20; i++) h = h * 31 + (h >>> 7);
        return h;
    }
}
```

`fork` leaves the left half available for another thread. This one continues with the right half, and then waits for the other with `join`. If nobody took the left one, it does it itself.

An idle thread **steals** pieces from the others. So the division does not need to be perfect.

A common mistake: calling `fork` on both halves, and then `join`. It works, but this thread gives work away and stays idle.

### The size of the pieces

Creating a task has a cost. If the piece is a single number, creating it costs more than the calculation. Between 100 and 5 million, the time was the same, from 26 to 28 ms.

So there is no need for the perfect size. It only cannot be **too small**, nor so large that there are not enough pieces for everyone: with a single piece, it went back to 108 ms.

### When parallel loses

| Task | In a line | In parallel (4) |
|---|---|---|
| Add 1,000 numbers | **0.0018 ms** | 0.0175 ms |
| Add 20 million numbers | **5.4 ms** | 7.7 ms |
| Sort 20 million numbers | 1,249 ms | **423 ms** |

Adding is so simple that a single thread already uses almost all the speed of the memory. More processors ask for data from the same place, and wait. Sorting has much more calculation for each number, and gains.

## Trade-offs

- **Measure before**: `parallelStream` is only one word, and can make things worse without any warning.
- **Do not wait for the network inside it**: `parallelStream` uses a pool shared by the whole program. A slow query there blocks the others. For network and disk, use virtual threads.
- **Do not change shared data**: each piece needs to calculate its own, and join at the end.
- **The order of the sum changes with `double`**: the result can differ in the last digits.
- **On a server**: if there are already 100 requests at the same time, the processors are busy. Parallelizing each one gains nothing.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 26 "Parallel Algorithms", Section 26.1 "The basics of fork-join parallelism", pp. 748-770 — [mitpress.mit.edu/9780262046305](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
