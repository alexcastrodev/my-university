---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Understand three costs of code without locks that do not appear in the source: two independent variables that slow each other down (**false sharing**), the compare-and-set that has to be repeated (**CAS under contention**), and the compare-and-set that succeeds when it should have failed (**the ABA problem**).

## Use Cases

- An algorithm with several threads gets slower when you add threads, and there is no lock in it.
- Choosing between `AtomicLong` and `LongAdder` for a metric.
- Reviewing a lock-free structure, or one that reuses objects.

## Deep Dive

### False sharing: neighbors that get in the way

The processor does not move one variable at a time between memory and cache. It moves a **cache line**, of 64 bytes on x86 and 128 on Apple processors. If two variables are on the same line, and each thread writes to one of them, the line travels from core to core on every write, although no data is shared.

```java
class Near {
    volatile long a;    // only thread 1 writes
    volatile long b;    // only thread 2 writes
}
```

20 million writes per thread, on an Apple M4 Max with JDK 25:

| Case | Time |
|---|---|
| one thread alone | 5 ms |
| two threads, `a` and `b` side by side | **20 ms** |
| two threads, `a` and `b` far apart | 5 ms |

In an array of counters, one per thread, it is worse. Four threads, 10 million writes each:

| Distance between the counters | Time |
|---|---|
| 8 bytes (side by side) | **206 ms** |
| 128 bytes | 12 ms |

The usual "one position of the array per thread, so there is no contention" is exactly the bad case.

### How to separate

The simplest is **not to write to shared memory in the loop**. Accumulate in a local variable and write once at the end:

```java
long sum = 0;
for (var order : part) sum += order.total();
results[id] = sum;                  // one write per thread
```

If the thread needs to publish all the time, leave space between the values. In an array, multiply the index:

```java
static final int STRIDE = 16;       // 16 longs = 128 bytes
counters.incrementAndGet(id * STRIDE);
```

The JDK has the annotation `@Contended`, which does this for fields. But, outside the JDK itself, it needs two options, and without the second one it is **ignored in silence**:

| Options | Time of two threads |
|---|---|
| only `--add-exports java.base/jdk.internal.vm.annotation=ALL-UNNAMED` | 17 ms (ignored) |
| the same, and `-XX:-RestrictContended` | 5 ms |

Because it is an internal API, prefer the ready classes: `LongAdder` already uses it inside.

### CAS: the attempt has a price

`compareAndSet(expected, new)` only writes if the value is still the expected one. If another thread got there first, it is necessary to read again and repeat:

```java
long old;
do {
    old = value.get();
} while (!value.compareAndSet(old, old + 1));
```

4 million sums, divided among the threads:

| Threads | CAS loop | Failures per sum | `AtomicLong` | `LongAdder` |
|---|---|---|---|---|
| 1 | 16 ms | 0 | 7 ms | 19 ms |
| 2 | 60 ms | 0.22 | 14 ms | 10 ms |
| 4 | 143 ms | 0.65 | 26 ms | 5 ms |
| 8 | **233 ms** | **1.39** | 48 ms | **2 ms** |

The total work is the same on every line. With 8 threads, each sum of the loop fails 1.39 times on average, and it takes 15 times longer than with one thread.

- `incrementAndGet` is faster than the loop because it uses a single instruction of the processor for the sum.
- `LongAdder` divides the value among several cells, far from each other, and adds them up when reading. It gets **faster** with more threads.

Use `LongAdder` for metrics that many write and few read. Use `AtomicLong` when you need the exact value at the moment of the change, such as a sequence number.

### The ABA problem

CAS asks "is the value still A?". It does not ask "did nothing happen?". The value may have gone from A to B and back to A.

Take a stack in which each node points to the next: `1 -> 2 -> 3`.

1. The slow thread is going to remove node 1. It reads `top = 1` and `next = 2`, and pauses.
2. Another thread removes 1 and 2, and puts **the same node 1** back. The stack is `1 -> 3`.
3. The slow thread wakes up and runs `compareAndSet(1, 2)`. The top is 1, so it **succeeds**.

```
stack: 1 2 3
another thread removes 1 and 2, returns the same node 1: 1 3
CAS of the slow thread: true
after: 2 3        <- 2 had already been removed
```

Node 2 is back on the stack, although someone else is already using it.

### Why it is rare in Java

If each `push` creates **a new node**, the problem does not happen. While the slow thread keeps a reference to node 1, the garbage collector does not reuse that memory, so no other node can be "equal" to it. With 4 threads and 200 rounds of 8,000 insertions, a simple stack like this had 0 errors.

The problem comes back when **you** reuse:

- a pool of objects or of nodes;
- an index of an array instead of a reference;
- a number or state that goes back to a previous value.

In these cases, keep a version together with the value:

```java
var top = new AtomicStampedReference<Node>(first, 0);

int[] stamp = new int[1];
Node old = top.get(stamp);
top.compareAndSet(old, old.next, stamp[0], stamp[0] + 1);
```

Repeating the case above with the version, the CAS of the slow thread returns `false`. It is the same idea as the `version` column of optimistic locking in a database, which also exists because "the value is the same" does not mean "nobody touched it".

### How to find these problems

- **False sharing** does not appear in a common profile: it looks like slow code. Suspect it when the time gets worse with more threads and there is no lock. On Linux, `perf c2c` shows the lines in dispute.
- **ABA** practically does not appear in tests with repetition. Use a tool that controls the order of the threads, such as Lincheck.

## Trade-offs

- **Spacing wastes cache.** 128 bytes for an 8-byte counter is fine for 16 counters, and terrible for one million.
- **`LongAdder` gives up precision during the count.** `sum()` is not an instant photo while others write.
- **Lock-free is not a synonym of faster.** Under a lot of contention, a loop that fails repeats work. Often the solution is to dispute less, not to change the mechanism (see `reducing-lock-contention`).
- **`AtomicStampedReference` allocates.** It creates one object per change. For a small value, a `record` with value and version in an `AtomicReference` has a similar cost and is easier to read.
- **The numbers depend on the machine.** Another processor will have others. For a decision, measure with JMH on the production hardware.
- **Do not write your own structure.** `ConcurrentLinkedQueue` already implements the Michael and Scott queue, with years of corrections.

## Documentation Links

- [Java SE 25: AtomicStampedReference](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/AtomicStampedReference.html) - doc
- [Java SE 25: LongAdder](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/LongAdder.html) - doc
- [JEP 142: Reduce Cache Contention on Specified Fields](https://openjdk.org/jeps/142) - doc
- [Michael and Scott, "Simple, Fast, and Practical Non-Blocking and Blocking Concurrent Queue Algorithms", PODC 1996](https://doi.org/10.1145/248052.248106) - paper
