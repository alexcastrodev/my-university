---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

The JVM ends when the last **normal** thread finishes. Two short programs show the two ways of getting this wrong:

| `main` started | What happened |
|---|---|
| A pool, without closing it | **Never ended**: the threads of the pool keep waiting for work |
| A virtual thread of 300 ms | Ended right away: **the work was lost** |

This lesson shows how to finish the work, stop the pool, and leave.

## Use Cases

- Finishing the orders in progress before a new version goes up.
- Discovering why a program does not end.
- Closing files and connections on the way out.

## Deep Dive

I ran everything with Java 25.

### The simple way: `try`

```java
try (var pool = Executors.newFixedThreadPool(4)) {
    pool.submit(() -> sendEmail());
}   // waits here until everything finishes
```

When the block ends, `close()` calls `shutdown()` and waits for the tasks. It has no time limit: if a task never ends, neither does the block.

### With a time limit

```java
pool.shutdown();                                     // nothing new gets in
if (!pool.awaitTermination(20, TimeUnit.SECONDS)) {
    List<Runnable> notStarted = pool.shutdownNow();  // interrupts the ones running
    log(notStarted.size() + " tasks were not started");
}
```

| Method | New tasks | In the queue | Running |
|---|---|---|---|
| `shutdown()` | Refuses | Will run | Will finish |
| `shutdownNow()` | Refuses | Gives them back | Asks them to stop |

Neither of them waits. The one that waits is `awaitTermination`. I had 5 tasks in a pool of 1 thread: `shutdownNow()` returned the 4 that had not started. A task sent after that gets `RejectedExecutionException`.

### `shutdownNow` only asks

It interrupts the thread, but Java does not stop anything by force. A task in a loop that never looks at the interruption kept running. The task has to cooperate:

```java
while (!Thread.currentThread().isInterrupted()) {
    processOne();
}
```

See [how to cancel a task](task-cancellation-and-interruption).

### Who the JVM waits for

| Thread | Does the JVM wait? |
|---|---|
| Normal | Yes |
| Daemon | No |
| Virtual | No: it is always daemon |

When the JVM leaves, a daemon thread disappears in the middle of what it was doing. In my test, not even its `finally` ran. So never leave important work only in it.

### Doing something on the way out

```java
Runtime.getRuntime().addShutdownHook(new Thread(() -> closeEverything()));
```

| How it ended | Did the hook run? | Exit code |
|---|---|---|
| `kill` (SIGTERM), as Docker and Kubernetes do | Yes | 143 |
| `kill -9` (SIGKILL) | **No** | 137 |
| `Runtime.halt(3)` | **No** | 3 |

Docker waits 10 seconds between the first and the second, and Kubernetes 30. The whole shutdown must fit in this time. Spring Boot already does this for you: see its `server.shutdown` setting.

### Stopping a consumer

If you wrote a loop that reads from a `BlockingQueue`, send a special item that means "stop", and leave the loop on receiving it. Everything that arrived before is processed first. With several consumers, send one for each.

## Trade-offs

- **Waiting or losing**: `shutdown()` loses nothing but may take long. `shutdownNow()` is quick, but leaves tasks undone. The common way is the first, with a limit, and then the second.
- **An error in a `submit` is not seen**: it stays in the `Future`. See [the concurrency tools](concurrency-utilities-executors-and-synchronizers).
- **Hooks run at the same time, in no order**: if one depends on another, put the two in the same hook.
- **Not even the hook is guaranteed**: the power can go out. What cannot be lost must already be saved.

## Documentation Links

- [ExecutorService — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html) — doc
- [ExecutorService.shutdown() — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html#shutdown()) — doc
- [ExecutorService.shutdownNow() — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html#shutdownNow()) — doc
- [ExecutorService.awaitTermination(long, TimeUnit) — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html#awaitTermination(long,java.util.concurrent.TimeUnit)) — doc
- [ExecutorService.close() — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html#close()) — doc
- [BlockingQueue — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/BlockingQueue.html) — doc
- [Thread.setUncaughtExceptionHandler — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.html#setUncaughtExceptionHandler(java.lang.Thread.UncaughtExceptionHandler)) — doc
- [Thread.setDefaultUncaughtExceptionHandler — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.html#setDefaultUncaughtExceptionHandler(java.lang.Thread.UncaughtExceptionHandler)) — doc
- [Thread.UncaughtExceptionHandler — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.UncaughtExceptionHandler.html) — doc
- [Runtime.addShutdownHook(Thread) — java.lang.Runtime API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Runtime.html#addShutdownHook(java.lang.Thread)) — doc
- [Thread.setDaemon(boolean) — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.html#setDaemon(boolean)) — doc
- [Thread.isDaemon() — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.html#isDaemon()) — doc
