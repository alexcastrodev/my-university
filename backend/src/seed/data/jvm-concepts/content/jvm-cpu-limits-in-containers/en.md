---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Understand what a **CPU limit** does to a JVM: how many threads it creates, why a service with 40% average CPU freezes for tens of milliseconds, and why it takes seconds to start. Memory limits have a lesson of their own (`managed-runtime-memory-in-containers`, in Kubernetes).

## Use Cases

- The p99 is bad, but the CPU graph is far from the limit.
- The application starts in 1 second on the laptop and in 10 in the cluster.
- Choosing `cpu` requests and limits for a Java service.
- A deploy that always takes 10 extra seconds and cuts requests in the middle.

## Deep Dive

The measurements use Temurin 25 in Docker, on a machine with 14 cores.

### How many CPUs the JVM sees

| Container | `availableProcessors()` | GC threads | JIT threads |
|---|---|---|---|
| `--cpus=1` | 1 | 1 | 2 |
| `--cpus=2` | 2 | 2 | 2 |
| `--cpus=4` | 4 | 4 | 3 |
| only `--cpu-shares` | **14** | 11 | 4 |

The JVM reads the **limit**, rounding up (1.5 becomes 2). It ignores the **weight** (`--cpu-shares`, which is the `requests` in Kubernetes). Without a limit, it sees the whole machine.

The number is used in many places: GC, JIT, the `commonPool` of parallel streams, the threads that carry virtual threads, and libraries that create a pool "by the number of CPUs".

### The limit is a quota of time, not of speed

`--cpus=1` does not give you one core. It gives **100 ms of CPU for each period of 100 ms**, to be spent on as many cores as there are threads. Eight threads spend it in 12.5 ms, and the kernel stops **the whole process** until the next period.

I measured it with a light thread that wakes up every 1 ms, next to a burst of 8 tasks of 25 ms, twice a second:

| Limit | Average CPU | Burst | Longest freeze |
|---|---|---|---|
| 1 | 42% | 185 ms | **89 ms** |
| 2 | 41% | 81 ms | **60 ms** |
| 4 | 43% | 29 ms | 16 ms |
| none | 43% | 27 ms | 8 ms |

The work was the same in the four rows, and so was the average (in percentage of one core). What changed was the freeze, which hits everything: requests, health checks, and the GC in the middle of a pause.

With the same work divided between 2 threads instead of 8, the longest freeze with 2 CPUs fell from 60 to **5 ms**.

### How to see it

```bash
cat /sys/fs/cgroup/cpu.stat
# nr_periods 100
# nr_throttled 40        <- in 40 of the 100 periods, the process was stopped
# throttled_usec ...
```

In Prometheus, `container_cpu_cfs_throttled_periods_total` divided by `container_cpu_cfs_periods_total`. The average CPU does not show the problem: it hides the peaks.

### What to do

1. **Consider not having a CPU limit.** With `requests`, the kernel divides by weight only when there is contention, and lets you use what is free. It depends on the policy of your cluster.
2. **Without a limit, say how many CPUs to use.** Otherwise, a pod that asked for 1 CPU on a machine with 64 creates dozens of GC threads:

   ```
   -XX:ActiveProcessorCount=2
   ```

3. **With a limit, prefer 2 or more**, and size the pools by the limit. A pool of 200 threads that compute spends the quota at once.
4. **Do not use `ActiveProcessorCount` larger than the limit.** With `--cpus=1` and the value 4, the JVM created 4 GC threads to share one CPU.

### Starting is the most expensive moment

The JVM loads classes, interprets and compiles, all at the same time. The time to compile and run a small Java file:

| Limit | Time |
|---|---|
| 0.25 | **3.5 s** |
| 0.5 | 1.3 s |
| 1 | 0.5 s |
| 2 | 0.25 s |
| 4 | 0.25 s |

With a quarter of a CPU, it took 14 times longer. A Spring application that starts in 3 s on the laptop can go over the limit of the `livenessProbe`, be restarted, and never start. Use a `startupProbe`, and reduce the work with an AOT cache (see `native-image-and-aot-cache-in-spring-boot`).

### Stopping: the signal needs to arrive

On a deploy, the container receives `SIGTERM`, and has 10 s in Docker (30 in Kubernetes) to finish. The signal goes to **process 1**.

| Entry script | Stopped in | Exit | `shutdownHook` |
|---|---|---|---|
| `java -jar app.jar` inside the script | **10.2 s** | 137 (killed) | did not run |
| `exec java -jar app.jar` | 0.2 s | 143 | ran |

Without `exec`, process 1 is the shell, which does not pass on the signal. Everything that depends on a clean shutdown is lost: finishing requests, returning connections, closing consumers.

```dockerfile
ENTRYPOINT ["java", "-jar", "/app.jar"]    # list form: there is no shell
```

## Trade-offs

- **Without a limit, the neighbor can take the idle CPU you were counting on.** Performance varies more, and the tests need to consider only the `requests`.
- **With a limit, it is predictable, but worse at the tail.** It makes sense to charge or isolate customers.
- **More replicas or more CPU?** Two pods of 2 CPUs normally respond better than four of 1, for the freeze and for the start.
- **Serial GC with 1 CPU is not a mistake.** With a single thread, G1 has nobody to work in parallel with. Choose explicitly and measure.
- **The numbers depend on the machine and on the kernel.** Repeat them on yours before deciding.

## Documentation Links

- [Java SE 25: the java command](https://docs.oracle.com/en/java/javase/25/docs/specs/man/java.html) - doc
- [Linux kernel: CFS Bandwidth Control](https://docs.kernel.org/scheduler/sched-bwc.html) - doc
- [Kubernetes: Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/) - doc
