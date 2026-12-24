---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

G1 is the default garbage collector on servers. It divides the memory into equal pieces, called **regions**. This lesson explains how this works and shows two problems that I measured: large objects that waste half of the memory, and the collection that no longer has where to copy.

## Use Cases

- Understand why the memory ended with "half of it free".
- Read `Humongous` and `Evacuation Failure` in the log.
- Decide the size of the heap.

## Deep Dive

I ran everything with JDK 25 and a heap of 256 MB.

### Regions

Each region is for new objects (eden), for those that survived (survivor) or for old ones (old). In a collection, G1 **copies** what is alive to empty regions and releases the old ones whole. This is why it always needs some free space.

By default, the size of the region depends on the heap:

| `-Xmx` | Region |
|---|---|
| 1 GB | 1 MB |
| 4 GB | 2 MB |
| 16 GB | 8 MB |
| 32 GB | 16 MB |

### Large objects waste memory

An object with half of a region or more is **humongous**. It occupies whole regions, and nobody uses what is left over. With regions of 1 MB:

| Size of each array | How many fit | Useful memory |
|---|---|---|
| 500 KB | 508 | 248 MB |
| **520 KB** | **254** | **128 MB** |
| 1,000 KB | 254 | 248 MB |
| **1,100 KB** | **127** | **136 MB** |

With 20 KB more per array, **half** of the memory disappeared.

Who creates objects like this: files read whole into memory, large JSON, a list with millions of items.

What to do, in order:

1. Read and write in parts (`InputStream`, blocks of 64 KB).
2. Give the initial size to a large list, so that it does not grow by copying.
3. If you cannot change the code, increase the region: `-XX:G1HeapRegionSize=4m`.

### When there is nowhere to copy

I kept a fixed quantity of living objects and created others without stopping:

| Living objects | Collections | With `Evacuation Failure` | `Pause Full` |
|---|---|---|---|
| 60 MB (23% of the heap) | 139 | 0 | 0 |
| 140 MB (55%) | 272 | 3 | 1 |
| 200 MB (78%) | 236 | **114** | **55** |

```
Pause Young (Concurrent Start) (G1 Evacuation Pause) (Evacuation Failure: Allocation) 246M->250M(256M)
```

`Pause Full` is the collection of the whole heap with the application stopped. In a large heap, it takes seconds.

If this appears, the heap is small for what is alive. Increase `-Xmx`, or keep fewer objects. A practical rule: what is alive should not pass half of the heap.

### Turn on the log

```
-Xlog:gc*:file=gc.log:time,uptime:filecount=5,filesize=20m
```

It costs almost nothing. Look for `Humongous`, `Evacuation Failure` and `Pause Full`.

## Trade-offs

- **`-XX:MaxGCPauseMillis` is a goal, not a guarantee.** A very low number makes G1 collect too often.
- **Do not set the size of the young area (`-Xmn`).** G1 adjusts it by itself to meet the goal.
- **Larger regions are fewer regions.** With few, G1 has less freedom to choose. Change this only because of humongous objects.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 6 "Garbage Collection Algorithms", "The G1 GC" section, pp. 172-192 — book
- [HotSpot Virtual Machine Garbage Collection Tuning Guide — Java SE 25](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector.html) — doc
- [JEP 307: Parallel Full GC for G1](https://openjdk.org/jeps/307) — doc
- [JDK-8199262: Adaptive IHOP](https://bugs.openjdk.org/browse/JDK-8199262) — doc
