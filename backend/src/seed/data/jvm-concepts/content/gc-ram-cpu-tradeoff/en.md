---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

It seems that the more garbage a program creates, the more work the **garbage collector** has. I created 10 GB of garbage, always with 1.6 GB of heap, changing only how much data stayed **in use**:

| Data in use | Time in the collector |
|---|---|
| Almost nothing | **5 ms** |
| 100 MB | 31 ms |
| 400 MB | 45 ms |
| 800 MB | **397 ms** |

The garbage was the same in all of them. What made the cost grow was what stayed **alive**.

This lesson explains why, and what it changes in the way of writing and configuring an application.

## Use Cases

- Understanding why the CPU of the collector went up.
- Deciding whether it is worth reusing objects.
- Deciding the size of a cache in memory.

## Deep Dive

I ran this with Java 25, on 4 CPUs, with the Parallel collector.

### The collector does not collect garbage

It does the opposite: it looks for what is **in use**, and takes it to a corner. The rest becomes free space, without anybody looking at it:

```viz
type: moves
mark 0 | A is in use: keep it where it is.
mark 2 | B is in use. The x are garbage: nobody looks at them.
swap 1 2 | Move B next to A.
mark 5 | C is in use.
swap 2 5 | Move C next to B. Everything after it is free space.
---
A
x
B
x
x
C
-
-
```

That is why an object that dies early costs almost nothing. And creating one is also cheap: it is taking the next free position.

### The cost, in one sentence

> Each collection costs according to what is alive. The number of collections depends on how much space is left over.

So there are three ways to spend less CPU on it:

| Way | Effect |
|---|---|
| More heap | Fewer collections |
| Creating fewer objects | Fewer collections |
| Keeping less data | Each collection is cheaper |

The first one is only a configuration. See [how to choose the size](heap-sizing-economics).

### Young and old

Going through 10 GB of cache at each collection would be too slow. So the collectors divide the heap:

- **Young**: where objects are born. It is collected all the time, and almost everything in it is already dead.
- **Old**: where the ones that survived go. It is collected rarely.

This works because most objects live very little: a text built to answer a request, for example, is useless soon after.

### What is really expensive

The objects that live **for a medium time**: enough to reach the old area, and then die. Examples: a cache that changes all the time, or a list with a million rows built for a report. If the CPU of the collector is high, look for them first.

### And the languages without a collector?

| | Memory used | Cost |
|---|---|---|
| Freeing by hand, or counting references | Only what is needed | At **each object** |
| Collector that moves, as in Java | What is needed, plus space left over | At each **collection**, according to what is alive |

Neither is better in everything. Java uses more memory to use less CPU per object.

## Trade-offs

- **Reusing objects "to help the collector" usually makes it worse**: they become old and live longer. It is worth it for expensive things, such as connections and large buffers.
- **A huge cache in the heap has a cost**: all of it is alive. Consider keeping it in a separate service.
- **Pause is another question**: this lesson is about the total CPU. For the time that the application stops, see [how to choose a collector](choosing-a-garbage-collector).
- **Without a measurement, it is a guess**: the [GC log](reading-gc-logs-and-safepoint-pauses) says how much it costs in your case.

## Documentation Links

- [HotSpot Virtual Machine Garbage Collection Tuning Guide — Java SE 25](https://docs.oracle.com/en/java/javase/25/gctuning/introduction-garbage-collection-tuning.html) — doc
- [JEP 439: Generational ZGC](https://openjdk.org/jeps/439) — doc
- [Andrew W. Appel, "Garbage Collection Can Be Faster Than Stack Allocation", Information Processing Letters 25(4), 1987](https://www.cs.princeton.edu/~appel/papers/45.pdf) — doc
