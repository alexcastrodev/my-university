---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

The `java.util.concurrent` package has ready-made tools to run tasks at the same time and to make one wait for another. They are good, but some hide errors. I scheduled a task to repeat every 20 ms, and made it fail on the third time:

| After 300 ms | |
|---|---|
| Expected | about 15 runs |
| What happened | **3 runs, and no message** |

This lesson shows which tool to choose, and what to be careful about in each one.

## Use Cases

- Calling two services at the same time and joining the answers.
- Limiting to 3 the simultaneous calls to a supplier.
- Waiting for all the parts to be ready before receiving requests.
- Repeating a task from time to time.

## Deep Dive

I measured with Java 25, on 4 cores.

### Which one to choose

| You need to | Use |
|---|---|
| Run tasks | `ExecutorService` |
| Receive the result of a task | `Future` |
| Limit how many run at once | `Semaphore` |
| Wait until N things happen, once | `CountDownLatch` |
| Make a group meet at each round | `CyclicBarrier` |
| Protect data, giving up if it takes long | `ReentrantLock` |
| Count | `AtomicLong` or `LongAdder` |

### Running tasks

```java
try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
    Future<Integer> price = pool.submit(() -> findPrice());
    Future<Integer> stock = pool.submit(() -> findStock());
    System.out.println(price.get() + " " + stock.get());
}
```

The two searches run at the same time, and `get()` waits for each one. When the block ends, the pool is closed.

For tasks that spend their time **waiting** (network, database), use virtual threads. 1,000 tasks of 20 ms each:

| Pool | Time |
|---|---|
| 20 threads | 1,058 ms |
| One virtual thread per task | **27 ms** |

For tasks that spend their time **calculating**, virtual threads do not help: use a fixed pool, with about one thread per core. See [the two thread models](thread-model-legacy-vs-virtual-threads).

### `submit` keeps the error to itself

```java
Future<?> f = pool.submit(() -> { throw new IllegalStateException("lost"); });
// nothing is printed
f.get();   // only here: ExecutionException, caused by IllegalStateException: lost
```

The exception stays inside the `Future`. If nobody calls `get()`, nobody knows. If you do not need the result, use `execute`: with it, the error is printed.

### The repetition that stops

It is the case at the beginning. When a scheduled task throws an exception, Java **cancels the next runs**. Catch the exception inside:

```java
var timer = Executors.newScheduledThreadPool(1);
timer.scheduleAtFixedRate(() -> {
    try {
        refresh();
    } catch (RuntimeException e) {
        log(e);          // without this, the first error ends the repetition
    }
}, 0, 20, TimeUnit.MILLISECONDS);
```

### Limiting with a semaphore

```java
var permits = new Semaphore(3);

permits.acquire();
try {
    callTheSupplier();
} finally {
    permits.release();
}
```

I ran 50 tasks with 3 permits: there were never more than 3 at once. The `finally` is essential. Without it, each error loses a permit, and after 3 errors everything stops.

### Waiting: once, or at each round

```java
var ready = new CountDownLatch(3);

// each of the 3 parts, when it finishes starting:
ready.countDown();

// whoever depends on the 3:
ready.await();
```

A `CountDownLatch` opens once and never closes again. If the group must meet several times, use the `CyclicBarrier`, which resets itself.

### A lock that gives up

`synchronized` waits as long as necessary. `ReentrantLock` can give up:

```java
if (lock.tryLock(100, TimeUnit.MILLISECONDS)) {
    try {
        update();
    } finally {
        lock.unlock();
    }
} else {
    answerBusy();
}
```

If you do not need this, stay with `synchronized`: it releases the lock on its own, even with an exception.

## Trade-offs

- **`Future` or `CompletableFuture`**: `get()` stops the thread until the answer arrives. To chain steps without waiting, see [CompletableFuture](completablefuture-composition).
- **Fixed pool**: its queue has no limit. If more arrives than it can handle, the memory grows. See [how to configure a pool](configuring-thread-pool-executor).
- **Two atomics are not one**: updating a balance and a counter, each in its `AtomicLong`, lets another thread see one changed and the other not. For the two together, use a lock.
- **Virtual threads have no limit**: 10,000 tasks can open 10,000 connections. Use a `Semaphore`.

## Lab

In this lab you get the `WorkCoordinator` class, which bundles four `java.util.concurrent` synchronization primitives behind a single class, each method exercising exactly one of them. The core idea is to use each synchronizer for what it is good at: a startup gate that opens once, a rendezvous reusable every round, a throttle that limits access to a resource and a reentrant lock. Picking the wrong primitive, or forgetting to release what you acquired, does not break compilation: it makes a test fail or hang.

**The scenario**

Several participant threads must start together, meet each round, compete for a limited number of permits and increment a shared counter.

- `WorkCoordinator.java`: the constructor takes `participantCount` and `permits` and creates a `CountDownLatch` (startup gate), a `CyclicBarrier` (round rendezvous), a `Semaphore` (permits), a `ReentrantLock` and an `AtomicInteger` (counter).

Note the difference in lifetime: the `CountDownLatch` gate can never be reopened or reset, while the `CyclicBarrier` resets itself and serves the next round.

**What you will do, step by step**

1. **Signal arrival (TODO-00).** In `arriveAtStartupGate()`, call `countDown()` on the latch. The gate only opens after every participant has called this once.
2. **Wait for the gate (TODO-01).** In `awaitStartupGate()`, block with `await()` until the count reaches zero.
3. **Round rendezvous (TODO-02).** In `awaitRoundBarrier()`, call `await()` on the barrier: it blocks until `participantCount` threads arrive and releases them all together. The same instance will be used again next round, unlike the latch.
4. **Run with a permit (TODO-03).** In `runWithPermit()`, acquire a permit (`acquire()`), run the task and release the permit in a `finally`. If the task throws and the release is not in `finally`, the permit leaks forever and every future caller blocks.
5. **Increment under a lock (TODO-04).** In `incrementUnderLock()`, acquire the lock, increment the counter, release the lock in a `finally` and return the new value.

**How you know you are done**

`mvn test` is all green, without hanging. You should be able to explain why the latch fits a one-time start and the barrier fits rounds, and what happens to the semaphore when the task throws.

**Optional challenges**

- **TODO-05:** implement `reentrantDoubleIncrement()`: acquire the lock and then call `incrementUnderLock()`, which acquires the SAME lock again on the same thread, twice, before releasing in a `finally`, returning the result of the second call. A non-reentrant lock would deadlock against itself here, and `ReentrantLock` does not.

**Prerequisites:** threads and `Runnable`, and basics of `synchronized` and shared mutable state.

**How to run it:** clone the repository, go into `java-concepts/concurrency-utilities-executors-and-synchronizers` and run `mvn test` (or, from the root, `mvn -pl java-concepts/concurrency-utilities-executors-and-synchronizers test`). The pending methods throw `UnsupportedOperationException("Not implemented yet.")` with a `TODO-NN` comment, so the red tests are your checklist.

## Documentation Links

- [ExecutorService — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html) — doc
- [Executors — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Executors.html) — doc
- [Future — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Future.html) — doc
- [CompletableFuture — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/CompletableFuture.html) — doc
- [CountDownLatch — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/CountDownLatch.html) — doc
- [Semaphore — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Semaphore.html) — doc
- [ReentrantLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReentrantLock.html) — doc
- [AtomicInteger — java.util.concurrent.atomic](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/AtomicInteger.html) — doc
