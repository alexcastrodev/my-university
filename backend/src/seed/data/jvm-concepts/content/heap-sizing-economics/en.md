---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

How much memory should you give to Java? Very little is expensive, and not only when there is an `OutOfMemoryError`. I ran the same program, which always has about 200 MB of data in use, with different sizes of heap:

| Heap | Time | CPU used | Time in the garbage collector |
|---|---|---|---|
| 260 MB | 2,853 ms | **7,460 ms** | 2,189 ms |
| 400 MB | 1,095 ms | 2,180 ms | 460 ms |
| 800 MB | **681 ms** | **750 ms** | 29 ms |
| 1,600 MB | 711 ms | 840 ms | 47 ms |
| 3,200 MB | 802 ms | 1,020 ms | 76 ms |

Saving memory at the beginning cost 10 times more CPU. From 800 MB on, there was no more gain.

This lesson shows how to find this point in your application.

## Use Cases

- Choosing the memory of a container.
- Understanding high CPU use in an application that does little.
- Reducing the bill without making the application slower.

## Deep Dive

I ran this with Java 25, on 4 CPUs, with the Parallel collector. Each number is the middle one of 3 runs.

### Why little memory uses CPU

Each time the heap fills up, the collector works. With little space left over, it fills up all the time: there were 248 collections with 260 MB, and 56 with 800 MB. See [how memory is exchanged for CPU](gc-ram-cpu-tradeoff).

And why did it get a little worse with 3,200 MB? The operating system only delivers the memory when it is used for the first time, and this takes time. When I asked for everything at the beginning, with `-XX:+AlwaysPreTouch`, it went down from 802 to 671 ms, the same as the others.

### The default uses only a quarter

If you say nothing, Java uses **25%** of the memory of the container:

| Container | Default heap | With 70% |
|---|---|---|
| 512 MB | 128 MB | 360 MB |
| 1 GB | 256 MB | 718 MB |
| 4 GB | 1 GB | 2,868 MB |

You pay for 1 GB and use 256 MB. In a container that only runs your application, say how much you want:

```bash
java -XX:MaxRAMPercentage=70 -jar app.jar
```

Do not use 100%: threads, classes and buffers live **outside** the heap. If the total passes the limit, the system kills the container, without any message from Java. See [the memory outside the heap](native-memory-and-footprint).

### How to choose

1. Measure how much stays in use **after** a collection, with the application under load. It is in the [GC log](reading-gc-logs-and-safepoint-pauses).
2. Start with a heap of 3 to 4 times this number. In my test, 800 MB is 4 times 200 MB.
3. Look at how much of the CPU goes to the collector. If it is above 5%, try more memory.
4. If increasing changes nothing, go back.

### Memory comes together with the CPU

In the cloud, you usually buy the two together: a common machine has 2 to 4 GB for each core. If your application uses the whole core and leaves memory over, that memory is already paid for. Give it to the heap.

## Trade-offs

- **The numbers are from one program**: yours has another rhythm. Copy the method, not the 800 MB.
- **`-Xmx` or a percentage**: the percentage follows the container when somebody changes its size. `-Xmx` is exact.
- **Very large heaps**: depending on the collector, the pauses grow. See [how to choose one](choosing-a-garbage-collector).
- **More memory hides a leak**: if the use after each collection always goes up, it is only a question of time. See [how to find it](heap-analysis-and-oom-diagnosis).

## Documentation Links

- [JDK Flight Recorder documentation — Java SE 25](https://docs.oracle.com/en/java/javase/25/jfapi/index.html) — doc
- [ThreadMXBean — Java SE 25 & JDK 25 (com.sun.management)](https://docs.oracle.com/en/java/javase/25/docs/api/jdk.management/com/sun/management/ThreadMXBean.html) — doc
- [MemoryMXBean — Java SE 26 & JDK 26 (getTotalGcCpuTime)](https://docs.oracle.com/en/java/javase/26/docs/api/java.management/java/lang/management/MemoryMXBean.html) — doc
- [JEP draft 8377305: Adaptive Heap Sizing for ZGC](https://openjdk.org/jeps/8377305) — doc
