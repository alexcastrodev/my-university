---
version: 1.1
updatedAt: 2026-12-23
---
## Objective

Understand how to size a `ThreadPoolExecutor` — why more threads isn't always faster, why compute-bound and I/O-bound workloads need opposite sizing strategies, and which half of this problem virtual threads actually solved.

## Use Cases

- Sizing a thread pool for a CPU-bound batch job (image processing, report generation) without over- or under-provisioning.
- Explaining why a REST server's thread pool needs many more threads than the machine has cores, when most of those threads spend their time blocked on a database call.
- Diagnosing a pool that's rejecting tasks (`RejectedExecutionException`, HTTP 429/503) because its queue and pool size don't match the actual workload.

## Deep Dive

### Every pool works the same way

Tasks go into a queue, and threads take them from there. Three numbers control a `ThreadPoolExecutor`: the core size, the maximum size, and the size of the queue. What surprises people is the **order** in which they are used when a task arrives:

1. Fewer threads than the core size? Create one.
2. Otherwise, put it in the queue.
3. **Only if the queue is full**, create a thread, up to the maximum.
4. Queue full and maximum reached: refuse the task.

### CPU-bound work: more threads than cores just adds overhead

For a purely compute-bound workload (no blocking on I/O, minimal lock contention), the ceiling is the number of cores available — not the number of cores on the whole machine, but however many the process is actually allowed to use (a 4-CPU Docker limit counts the same as a genuine 4-core box). Oaks benchmarks calculating 10,000 mock stock histories on a 4-core machine:

```
1 thread:   55.2s (100%)
2 threads:  28.3s (51.2%)
4 threads:  13.9s (25.1%)  <- matches the core count
8 threads:  14.3s (25.9%)  <- no further gain, slightly worse
16 threads: 14.5s (26.2%)
```

Scaling roughly tracks core count up to 4, then flattens — extra threads beyond that just add coordination overhead (contending for the run queue, more context switching) without adding compute capacity, because there's no more CPU to give them.

### I/O-bound work needs a very different number

A thread blocked waiting on a database call or a network response isn't using its CPU core at all — the core sits idle unless *another* thread is scheduled onto it. That means an I/O-heavy workload benefits from a pool much larger than the core count, since most threads are blocked at any given moment rather than actually computing. This is the exact opposite intuition from the CPU-bound case above, and conflating the two is the most common thread-pool-sizing mistake.

### The maximum that is never used

Read step 3 again. With a queue that has no limit, it never fills up, so the maximum is **never** used. I sent 200 tasks that wait for 50 ms each:

| Pool | Threads that ran | Refused | Total time |
|---|---|---|---|
| core 2, max 50, queue with no limit | **2** | 0 | **5,050 ms** |
| core 2, max 50, queue of 100 | 50 | **50** | 160 ms |
| core 50, max 50, queue of 150 | 50 | 0 | 205 ms |

The first line was configured "up to 50 threads", and worked with 2. It is a common configuration: the `ThreadPoolTaskExecutor` of Spring also comes with a queue with practically no limit.

The simplest solution is the last line: **core size equal to the maximum, and a queue with a limit**. The threads exist when they are needed, and the queue absorbs a peak.

The size of the queue is a decision about waiting. A task that waited for 3 seconds may no longer matter to anyone. When the queue fills up, `ThreadPoolExecutor` throws `RejectedExecutionException`, and a server should turn this into an honest HTTP 429 or 503.

## Trade-offs

- **Sizing for CPU-bound work is close to a hard science (≈ core count); sizing for I/O-bound work is closer to art** — a self-tuning or generously-sized pool for I/O-bound work will often get 80-90% of optimal performance, but getting it badly wrong (too small) can tank throughput far more than overestimating a CPU-bound pool does.
- **Idle threads are cheap, and not free.** 2,000 threads doing nothing occupied 106 MB of stack on Java 25 (see `native-memory-and-footprint`). The memory grows with whoever uses the stack deeply, and each one that wakes up competes for CPU.
- **Book vs today**: this book's I/O-bound sizing advice — provision *many* more platform threads than cores, because most of them are blocked at any moment — is exactly the problem **virtual threads (Project Loom, JEP 444, finalized JDK 21)** were built to eliminate. A blocked virtual thread doesn't pin the OS thread it's running on; the platform thread underneath is freed to run other virtual threads, so an I/O-bound workload using `Executors.newVirtualThreadPerTaskExecutor()` mostly doesn't need this sizing exercise at all — one virtual thread per task, no pool-size tuning. **This does not replace the CPU-bound half of this concept** — virtual threads don't create more CPU cores, so a compute-bound workload still needs roughly one worker per core either way; the sizing problem virtual threads solve is specifically the I/O-bound one.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 9 "Threading and Synchronization Performance", "Thread Pools and ThreadPoolExecutors", pp. 268-278 — book
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444) — doc
- [ThreadPoolExecutor — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html) — doc
- [Executors.newVirtualThreadPerTaskExecutor — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Executors.html#newVirtualThreadPerTaskExecutor()) — doc
