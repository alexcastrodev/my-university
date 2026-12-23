---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A server handles many requests at the same time, and most of them are only waiting: for the database, for another service. The question is what a waiting request costs. With one operating system thread for each, it costs a lot, and there is a limit. With **virtual threads**, it costs little.

The debate is old. In 2003, von Behren, Condit and Brewer argued against the idea that a highly concurrent server needs event-based code. The weaknesses attributed to threads, they said, belonged to the implementations of the time, not to the model. Java 21 delivered that implementation, and Spring Boot turns it on with one property.

This concept measures where that helps, where it changes nothing, and what it silently breaks when the application shuts down. Spring Boot 4.2.1, Java 25, in a container with 2 CPUs.

## Use Cases

- **Services that call other services** and spend most of their time waiting.
- **Many slow connections** at the same time.
- **Deploying without losing requests** that are in progress.
- **Background tasks** that need to finish before the process ends.

## Deep Dive

### One property

```properties
spring.threads.virtual.enabled=true
```

Tomcat, `@Async` and scheduled tasks start using virtual threads. The controller code does not change.

### Where it helps: waiting

2,000 simultaneous requests, each waiting 200 ms:

| Threads | Total time | Handled at the same time | OS threads |
|---|---|---|---|
| platform (default) | 2.06 to 2.14 s | 200 | 219 |
| virtual | 0.60 to 0.81 s in 4 of 5 runs, 1.63 s in the other | up to 1,999 | 23 |

The first row can be calculated without a test. By Little's law, throughput is concurrency divided by time: 200 threads / 0.2 s = 1,000 requests per second, so 2,000 take 2 seconds. Tomcat's limit of 200 threads was the bottleneck.

### Where it changes nothing: another limit

500 requests, each with a 50 ms query, and the default pool of 10 connections:

| Threads | Total time |
|---|---|
| platform | 2.9 s |
| virtual | 2.9 s |

The same math: 10 / 0.05 s = 200 per second. The bottleneck is the pool. Virtual threads only move the queue from one place to another, and now thousands of requests can wait for a connection and time out together.

And here is the change that requires attention: the 200 thread limit **protected** the dependencies by accident. Without it, 2,000 requests reach the next service at once. Put an explicit limit where it matters, for instance with `@ConcurrencyLimit` (see `resilience-retryable-concurrency-limit-and-circuit-breakers`).

### CPU work

A virtual thread does not make a computation faster. 300 requests with 35 ms of pure calculation, 2 CPUs: the total was 7.7 s with platform threads and 4.5 s with virtual ones, because 200 threads fighting for 2 CPUs also have a cost. Still, half of the requests waited more than 2 seconds. For computation, what helps is limiting concurrency, or more CPU.

### What to check before turning it on

- **`synchronized`.** Up to Java 23, waiting inside a `synchronized` block held the operating system thread. Java 24 solved it (JEP 491). On Java 21, check your libraries.
- **`ThreadLocal` with large objects.** With 200 threads there were 200 copies. Now there may be thousands.
- **Do not pool virtual threads.** They are cheap to create, and are made to be used once.

### Shutting down

At every deploy, the orchestrator sends `SIGTERM`. A 3 second request was in progress:

| Configuration | The request in progress |
|---|---|
| default (`server.shutdown=graceful`) | 200, after 3 s |
| `server.shutdown=immediate` | connection closed |
| graceful, limit of 1 s | connection closed after 1 s |

By default, Tomcat stops accepting new connections and waits for the current ones, for up to 30 seconds:

```properties
spring.lifecycle.timeout-per-shutdown-phase=30s
```

New connections were refused as soon as the shutdown began. In Kubernetes, the pod still receives traffic for a few moments after the signal, until everyone learns that it is leaving. That is why a short pause before `SIGTERM` is used, and why the total limit has to be greater than the sum:

```yaml
spec:
  terminationGracePeriodSeconds: 45     # more than 5 + 30
  containers:
    - name: app
      lifecycle:
        preStop:
          sleep: { seconds: 5 }
```

After `terminationGracePeriodSeconds` comes `SIGKILL`, and nothing in the application runs.

### The background task that disappears

An endpoint started an `@Async` task of 4 seconds and answered. The `SIGTERM` came 1 second later:

| Threads | The task |
|---|---|
| platform | finished |
| virtual | **vanished**, with no line in the log |
| virtual, with `await-termination` | finished |

With platform threads, the shutdown waited for the executor. With virtual ones, by default, it did not. Turning on virtual threads takes away a guarantee nobody had noticed. To get it back:

```properties
spring.task.execution.shutdown.await-termination=true
spring.task.execution.shutdown.await-termination-period=20s
```

This covers a planned shutdown. A task that cannot be lost needs to be in the database or in a queue, because a crash gives no notice.

## Trade-offs

- **Virtual or reactive.** Virtual threads give similar capacity for code that waits, with ordinary code, a readable stack trace and a debugger. Reactive still makes sense for streams of data with backpressure.
- **More concurrency uses more memory.** 2,000 requests in progress are 2,000 bodies and sets of objects in memory. The previous limit also protected against that.
- **A long shutdown limit slows down the deploy.** With 30 s and 10 instances replaced one by one, that can be 5 minutes. Look at the slowest legitimate request and leave some room.
- **Test the shutdown.** Send a `SIGTERM` with a request in progress. It is a 10 second test, and shows what the configuration really does:
  ```bash
  curl "http://localhost:8080/slow" & sleep 1; docker stop app; wait
  ```

## Documentation Links

- [Why Events Are a Bad Idea for High-concurrency Servers (von Behren, Condit and Brewer, HotOS 2003)](https://www.usenix.org/conference/hotos-ix/why-events-are-bad-idea-high-concurrency-servers) - paper
- [A Proof for the Queuing Formula: L = λW (John Little, Operations Research, 1961)](https://doi.org/10.1287/opre.9.3.383) - paper
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444) - doc
- [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491) - doc
- [Spring Boot Reference: Graceful Shutdown](https://docs.spring.io/spring-boot/reference/web/graceful-shutdown.html) - doc
- [Spring Boot Reference: Task Execution and Scheduling](https://docs.spring.io/spring-boot/reference/features/task-execution-and-scheduling.html) - doc
- [Kubernetes: Pod Lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) - doc
