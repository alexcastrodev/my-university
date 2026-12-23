---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

The application freezes for 2 seconds, from time to time. Someone says "it must be the garbage collector". It may be, and there is a file that answers this in one minute, if it was turned on.

The GC log costs almost nothing and stays on in production. The problem is that few people learned to read it, and that one of the most confusing pauses **does not appear in it**.

This concept shows how to turn it on, how to recognize three patterns, and the case of a pause that the GC log says took 3 ms, and in fact took 2 seconds.

## Use Cases

- **Finding out whether a freeze is the GC's fault.**
- **Recognizing a memory leak** hours before the `OutOfMemoryError`.
- **Deciding the heap size** with data.
- **Checking the effect** of changing the collector or the version of Java.

## Deep Dive

### Turning it on

```bash
java -Xlog:gc,safepoint:file=/var/log/app/gc.log:time,uptime,level,tags:filecount=5,filesize=20M -jar app.jar
```

It keeps 5 files of 20 MB and goes around, so it does not fill the disk. The two words at the beginning say what to record: `gc`, one line per collection, and `safepoint`, which we will need at the end. Use `gc*` when you want all the details.

### Reading a line

```text
[4.030s][info][gc] GC(1120) Pause Young (Normal) (G1 Evacuation Pause) 76M->1M(128M) 1.792ms
```

From left to right: collection number 1120, of the young area, because it was full. The heap went from **76 MB to 1 MB**, with 128 MB of total size, and the application stopped for **1.8 ms**.

The number that matters most is not the pause. It is the one after the arrow: what **remained**, that is, what is really in use.

### Three patterns

**Healthy.** A program that creates a lot and keeps nothing. There were 1,121 pauses in 4 seconds, and after each one the heap went back to 1 MB. Many collections do not mean a problem: it is the normal way of working.

**Leak.** The same number, in a program that keeps what it should not:

```text
[0.100s] GC(0)   Pause Young (Normal)              48M->3M(128M)     6.876ms
[0.133s] GC(1)   Pause Young (Normal)              60M->6M(128M)     5.780ms
[0.566s] GC(101) Pause Full (G1 Compaction Pause)  127M->116M(128M)  7.998ms
[0.616s] GC(115) Pause Full (G1 Compaction Pause)  126M->119M(128M)  7.880ms
[0.638s] GC(120) Pause Full (G1 Compaction Pause)  125M->120M(128M)  7.995ms
```

What remains goes up: 3, 6, 116, 119, 120. When it gets close to the total, `Pause Full` appears, the most expensive collection, and each one frees less. In this example there were 88. The `OutOfMemoryError` comes at the end, and the log had already been announcing it since the first seconds. In a real system, these are hours or days. The next step is to see **what** is being kept: `heap-analysis-and-oom-diagnosis`.

**Large objects.** An array that occupies half a region of G1 or more is *humongous*, and goes through another path:

```text
[0.180s] GC(0) Pause Young (Concurrent Start) (G1 Humongous Allocation) 58M->3M(128M) 8.879ms
```

I created arrays of 1.5 MB, with regions of 1 MB. If this appears a lot, look for whoever creates large arrays (entire files in memory, lists with no pagination), or increase the region with `-XX:G1HeapRegionSize`.

### The pause that the log does not show

To collect, the JVM needs all the threads to stop. It does not interrupt them anywhere: it asks, and each one stops at the next **safepoint**, a place in the code where that is allowed. The compiler puts these checks at the end of methods and in loops.

But in a loop counted with an `int`, it may take the check out, to run faster. A thread in a long one of these does not stop, and **all the others wait for it**, already stopped.

I ran a loop with 1.5 billion iterations in one thread, and asked for a collection in another:

```text
Safepoint "ParallelGCCollect", Reaching safepoint: 2065685751 ns, At safepoint: 3448500 ns, Total: 2069151584 ns
```

The collection took 3.4 ms. **Reaching** it took 2,065 ms. Whoever looks only at the `gc` line sees a pause of 3 ms, and the users saw 2 seconds.

The same program, with two collectors:

| Collector | Longest wait to reach the safepoint, in 3 collections |
|---|---|
| Parallel | 2,239 ms |
| G1 | 12 ms |

G1 turns on a protection, *loop strip mining*, which checks every 1,000 iterations. ZGC and Shenandoah too. In Parallel and Serial it is off by default, and `-XX:+UseCountedLoopSafepoints` turns it on, with some cost.

Check which one you are using: in a container with less than 2 CPUs or little memory, the JVM may choose **Serial** on its own.

### A script for the next freeze

1. At the time of the freeze, is there a line with a large pause? Then it is the GC.
2. Did it not appear, but `Reaching safepoint` is high? It is a thread that takes time to stop.
3. Are both low? The JVM is innocent. Look for a lock, the database, or the CPU limit of the container.

For the third case, see `thread-dumps-and-diagnosing-hangs-with-jcmd` and `java-flight-recorder`.

## Trade-offs

- **Leave it on always.** The cost is of a few lines per second, and turning it on after the problem means waiting for the next one.
- **Do not adjust without looking.** Copying JVM options from an article, with no log before and after, is guesswork. The most common solution is more heap, or creating less garbage.
- **Average pause deceives.** Look at the largest ones and at the total time stopped per minute.
- **One file per instance.** In a container, send it to the standard output or to a volume, or it disappears together with the pod, exactly when it was needed.
- **My numbers are from a 128 MB heap.** They serve to recognize the shape. In a large heap, the pauses and the intervals are others.

## Documentation Links

- [The java command, Java 25: unified logging with -Xlog](https://docs.oracle.com/en/java/javase/25/docs/specs/man/java.html) - doc
- [JEP 271: Unified GC Logging](https://openjdk.org/jeps/271) - doc
- [Oracle: G1 Garbage Collector Tuning, Java 25](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector-tuning.html) - doc
- [HotSpot Glossary: safepoint](https://openjdk.org/groups/hotspot/docs/HotSpotGlossary.html) - doc
