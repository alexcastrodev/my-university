---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

I divided the same work among 4 threads, with everything inside a lock:

| | Time |
|---|---|
| 1 thread | 56 ms |
| 4 threads | **92 ms** |

With 4 times more threads, it got **slower**. Only one works at a time, and the others spend time entering and leaving the queue. This is called **contention**.

This lesson shows four ways to reduce it. Start with the first.

## Use Cases

- The CPU is idle, there are many requests waiting, and more threads do not help.
- A thread dump shows many threads `BLOCKED` on the same lock.
- A counter used by all requests.

## Deep Dive

I measured with Java 25, on 4 cores.

### 1. Hold the lock for less time

```java
synchronized void record(int id) {
    long value = calculate(id);     // slow, and does not touch shared data
    total += value;
}
```

The calculation does not need the lock. Take it out:

```java
void record(int id) {
    long value = calculate(id);     // each thread calculates on its own
    synchronized (this) {
        total += value;
    }
}
```

It went from 92 to 48 ms. Do the same with log messages, conversions, and mainly **calls to the network or the database**: never make them holding a lock.

### 2. Several locks instead of one

Whoever changes account 7 does not need to wait for whoever changes account 8. Instead of one lock for everything, use several, and choose by the number of the account:

```java
class Balances {
    private final long[] balance = new long[1024];
    private final Object[] locks = new Object[64];

    Balances() {
        for (int i = 0; i < locks.length; i++) locks[i] = new Object();
    }

    void add(int account, long value) {
        synchronized (locks[account % locks.length]) {
            balance[account] += value;
        }
    }
}
```

With 1,024 accounts, 4 threads, and the calculation inside the lock:

| Locks | Time |
|---|---|
| 1 | 97 ms |
| 4 | 33 ms |
| 16 | 20 ms |
| 64 | **17 ms** |

From 16 to 64 little changes, because the 4 threads already rarely meet.

### 3. Use what is ready

`ConcurrentHashMap` already does this inside. 8 threads, 500,000 operations each:

| Map | Only reads | 10% writes |
|---|---|---|
| `Collections.synchronizedMap` | 126 ms | 206 ms |
| `ConcurrentHashMap` | **8 ms** | **21 ms** |

Changing one line here gives more than most optimizations.

### 4. Counters: `LongAdder`

In an `AtomicLong`, all threads fight for the same number. `LongAdder` keeps several numbers, each thread adds to one, and `sum()` adds them all. 8 threads, 1 million each:

| | Time |
|---|---|
| `AtomicLong` | 193 ms |
| `LongAdder` | **38 ms** |

In this same loop, `synchronized` took 36 ms. A loop that only counts is not a real program: measure in yours.

### How far it can go

If 5% of the work can only be done one at a time, this is the limit, by Amdahl's law:

| Cores | How many times faster |
|---|---|
| 8 | 5.9 |
| 64 | 15.4 |
| Infinite | **20** |

That is why reducing what is inside the lock is worth more than buying cores.

## Trade-offs

- **Too small is also wrong**: if two values must change together, keep them in the same block. If you separate them, another thread sees one new and the other old.
- **Several locks can block each other**: if an operation needs two of them, always take them in the same order. See [how to avoid deadlock](deadlock-lock-ordering-and-avoidance).
- **`sum()` is not exact while others add**: it is good for statistics, not for deciding whether there is still stock.
- **Measure first**: a lock that nobody disputes is cheap. Look for `BLOCKED` threads in a thread dump before changing anything.

## Documentation Links

- [LongAdder — java.util.concurrent.atomic](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/LongAdder.html) — doc
- [LongAccumulator — java.util.concurrent.atomic](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/LongAccumulator.html) — doc
- [AtomicLong — java.util.concurrent.atomic](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/AtomicLong.html) — doc
- [ConcurrentHashMap — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html) — doc
- [ReentrantReadWriteLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReentrantReadWriteLock.html) — doc
- [ReadWriteLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReadWriteLock.html) — doc
