---
version: 1.1
updatedAt: 2026-12-23
---
## Objective

Understand how the JVM's generational garbage collectors trade off pause time, throughput, and CPU overhead against each other, and which collector the JVM actually reaches for by default today versus what a 2020-era book assumes.

## Use Cases

- Diagnosing why a service has occasional multi-hundred-millisecond latency spikes and picking a collector that fixes it instead of just adding heap.
- Choosing GC flags for a CPU-constrained container (e.g. a single-vCPU pod) where a "better" collector can actually make things slower.
- Explaining GC trade-offs precisely in a performance/system-design interview instead of "G1 is the modern one."

## Deep Dive

### Generational collection: why splitting the heap works

Most objects die young — a loop variable, a request-scoped DTO, a `StringBuilder` used to assemble one response. The JVM exploits this "generational hypothesis" by splitting the heap into a small **young generation** (further split into eden and two survivor spaces) and a larger **old generation**. New objects are allocated in eden; a **minor GC** collects just the young generation, which is fast because most of what it scans is already garbage. Objects that survive several minor GCs get promoted to the old generation, which is collected far less often by a **major GC**.

Every collector also has to deal with heap fragmentation: freeing an object's memory isn't enough if the free space is scattered in small gaps too small for the next allocation, so collectors periodically **compact** the heap — relocating live objects to leave one contiguous free region. How aggressively and how often a collector compacts is most of what distinguishes the algorithms below.

### The lineup: what the JVM actually offers

```
Serial       — single-threaded, stop-the-world. Default on small machines/containers up to JDK 26.
Parallel     — multi-threaded stop-the-world, optimized for throughput (was "Throughput" collector).
G1           — regional heap, incremental/mostly-concurrent, aims for a target max pause time.
                Default on larger machines since JDK 9, and in every environment since JDK 27.
ZGC          — concurrent, region-based, sub-millisecond pauses regardless of heap size.
                Generational since JDK 21 (JEP 439) — young/old like the others, not the flat
                single-generation design it launched with.
Shenandoah   — concurrent, compacts while the application keeps running; low-pause like ZGC,
                different implementation approach (Red Hat/OpenJDK).
```

### Choosing under CPU pressure: the book's own numbers

Oaks benchmarks a single-CPU batch job (computing stock history for 100,000 stocks) under three collectors:

```
Serial:      434s elapsed, 79s paused for GC
Throughput:  503s elapsed, 144s paused for GC
G1:          501s elapsed, 97s paused for GC
```

The lesson isn't "Serial is best" — it's *why* G1 loses here: G1's background threads (concurrent marking, refinement) need spare CPU cycles to run alongside the application. On a single core, those threads compete directly with the actual work instead of running on genuinely idle cores, costing roughly 49 of G1's 501 seconds. The same G1 that wins decisively on a multi-core web server (better 99th-percentile latency by avoiding full GCs) can lose to the dead-simple Serial collector on a CPU-starved single-core batch job. The generalizable rule: **a "better" collector's background work has to come from somewhere** — on constrained hardware, that somewhere is your application's own CPU time.

### Since JDK 27, G1 is the default everywhere

Up to JDK 26, the JVM looked at the machine before choosing, and a small container received Serial without anyone asking for it. JEP 523 removed that choice. The same command, `java -XX:+PrintFlagsFinal -version`, in containers with different limits:

| Limits | JDK 25 | JDK 27 |
|---|---|---|
| 1 CPU, 1 GB | Serial | **G1** |
| 1 CPU, 4 GB | Serial | **G1** |
| 4 CPUs, 1 GB | Serial | **G1** |
| 4 CPUs, 4 GB | G1 | G1 |

The third row surprises many people: even with 4 CPUs, little memory was enough to select Serial. A Kubernetes pod with a memory limit of 1 GB is in that situation, and changes collector when it moves to JDK 27.

In a short test with 1 CPU and 1 GB (6 million small allocations, three runs each), the time was similar, 579 to 802 ms with G1 and 598 to 650 ms with Serial, and the process with G1 used about 8% more memory (389 against 361 MB on average). That is not a verdict: measure with your application, and if you prefer the previous behavior, say so with `-XX:+UseSerialGC`. Declaring the collector also protects you from the next change of default.

## Trade-offs

- **G1's concurrent background threads need spare CPU, or they steal it from the application** — the exact mechanism behind the batch-job numbers above; a collector with more background work isn't free just because it doesn't stop the world as often.
- **Low-pause collectors (ZGC, Shenandoah) trade some throughput and memory overhead for consistently tiny pauses** — worth it for a latency-sensitive API where a single 500ms GC pause is a customer-visible spike, wasteful overhead for a batch job where only total elapsed time matters.
- **Book vs today**: this book (2nd ed., 2020, targeting JDK 8/11) frames G1 as "often the better choice" in JDK 11 and lists ZGC/Shenandoah under "Experimental GC Algorithms." Since then: **G1 has been the out-of-the-box default on multi-CPU machines since JDK 9** (not just "often the better choice" — it's what you get if you set nothing); **ZGC and Shenandoah are both long since production-grade**, not experimental, and **Generational ZGC (JEP 439, JDK 21)** closed most of the throughput gap ZGC used to have versus G1 by adopting the same young/old split every other collector already used; and the book's separate CMS (Concurrent Mark Sweep) chapter describes a collector that was **deprecated in JDK 9 and removed entirely in JDK 14** — don't reach for `-XX:+UseConcMarkSweepGC` on any current JDK, it doesn't exist.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 5 "An Introduction to Garbage Collection", pp. 121-152, and Chapter 6 "Garbage Collection Algorithms", pp. 153-201 — book
- [HotSpot Virtual Machine Garbage Collection Tuning Guide — Java SE 25](https://docs.oracle.com/en/java/javase/25/gctuning/introduction-garbage-collection-tuning.html) — doc
- [JEP 439: Generational ZGC](https://openjdk.org/jeps/439) — doc
- [Shenandoah GC — OpenJDK Wiki](https://wiki.openjdk.org/display/shenandoah/Main) — doc
- [JEP 523: Make G1 the Default Garbage Collector in All Environments](https://openjdk.org/jeps/523) - doc
