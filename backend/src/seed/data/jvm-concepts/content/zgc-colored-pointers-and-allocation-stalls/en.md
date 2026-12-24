---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

ZGC is a garbage collector with pauses of less than one millisecond, even with a very large heap. But "short pause" does not mean "never waits". This lesson explains how it works, compares it with G1 and shows what happens when memory is lacking.

## Use Cases

- Reduce the slowest responses of an API.
- Decide between G1 and ZGC.
- Understand `Allocation Stall` in the log.

## Deep Dive

I ran everything with JDK 25: 4 threads creating objects without stopping, for 6 seconds.

### The idea

G1 stops the application to move objects. ZGC moves them **while the application runs**. For this, it uses some bits of the reference itself, the "color", to know if that address is still valid. When reading a reference, a small piece of code verifies the color and corrects the address if necessary.

You do not see any of this in the code. The cost is in this verification and in more CPU and memory.

### The comparison

| Collector and heap | Longest pause in the log | Longest wait of the application | Work done |
|---|---|---|---|
| G1, 2 GB | 22.5 ms | 23.3 ms | 6.56 million batches |
| Parallel, 2 GB | 39.3 ms | 39.5 ms | 6.52 million |
| **ZGC, 2 GB** | **0.014 ms** | **2.9 ms** | 5.22 million |
| **ZGC, 512 MB** | **0.009 ms** | **4.9 ms** | 3.53 million |

Two lessons:

1. ZGC reduced the longest wait by 8 times, and did 20% less work.
2. The wait of the application was much longer than the pause in the log.

### Where the difference comes from: `Allocation Stall`

In my test, the threads create objects faster than ZGC cleans. When the memory ends, the thread that asked for it **waits**. ZGC does not count this as a pause, because the others can continue. For the user, it is the same thing.

With 512 MB, there were 3,240 lines with `Allocation Stall` in the log. With 2 GB, 519.

```bash
grep -c 'Allocation Stall' gc.log
```

If it is not zero:

1. **Increase the heap.** It is what solves it most of the time. ZGC needs free space to work with calm.
2. Create fewer objects (see `async-profiler-and-flame-graphs`).
3. Verify if there is CPU left: ZGC works at the same time as the application.

### How to turn it on

```
-XX:+UseZGC -Xmx4g -Xlog:gc*:file=gc.log
```

There is almost nothing else to adjust. In JDK 25, ZGC is always generational. The option `-XX:+ZGenerational`, of JDK 21, is no longer necessary.

### When to choose it

| Situation | Choice |
|---|---|
| common application, heap up to some GB | G1, the default |
| the slowest responses matter, and there is memory left | **ZGC** |
| processing at night, where only the total time matters | Parallel |
| container with one CPU or little memory | not ZGC |

## Trade-offs

- **It does not solve slowness that comes from the database or from a lock.** See in the log if the pauses coincide with the slow requests.
- **It uses more memory than G1** for the same application. Leave room in the limit of the container.
- **The test must be with your application.** Mine creates objects at an exaggerated rate, to show the limit.

## Documentation Links

- [JEP 439: Generational ZGC](https://openjdk.org/jeps/439) — doc
- [JEP 474: ZGC: Generational Mode by Default](https://openjdk.org/jeps/474) — doc
- [JEP 490: ZGC: Remove the Non-Generational Mode](https://openjdk.org/jeps/490) — doc
- [The Z Garbage Collector — HotSpot GC Tuning Guide, Java SE 25](https://docs.oracle.com/en/java/javase/25/gctuning/z-garbage-collector.html) — doc
