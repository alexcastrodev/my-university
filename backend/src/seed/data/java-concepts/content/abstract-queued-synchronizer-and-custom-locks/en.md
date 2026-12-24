---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

`ReentrantLock`, `Semaphore` and `CountDownLatch` seem very different. Inside, they are built on the same class: `AbstractQueuedSynchronizer`, or **AQS**. It keeps:

- **a number**, the state;
- **a queue** of threads that are waiting.

Whoever builds on it only answers one question: "with this number, can this thread go on?". Putting threads to sleep and waking them, the hard part, is already done.

In this lesson we build a lock with it. With 8 threads adding 200,000 each:

| | Result |
|---|---|
| Expected | 1,600,000 |
| Without a lock | 508,843 |
| With our lock | **1,600,000** |

## Use Cases

- Understanding what a thread dump says when `AbstractQueuedSynchronizer` appears in it.
- Understanding why `ReentrantLock` needs one `unlock()` for each `lock()`.
- Building a way of waiting that does not exist ready-made. It is rare.

## Deep Dive

I ran everything with Java 25.

### A lock

State 0 is free, and 1 is taken:

```java
class OneAtATime {
    private static class Sync extends AbstractQueuedSynchronizer {
        protected boolean tryAcquire(int n) {
            return compareAndSetState(0, 1);   // free? then it is mine
        }
        protected boolean tryRelease(int n) {
            setState(0);
            return true;                       // wake up the next one
        }
    }

    private final Sync sync = new Sync();

    void lock()   { sync.acquire(1); }
    void unlock() { sync.release(1); }
}
```

What happens in each call:

```mermaid
flowchart TD
    A["lock()"] --> B{"tryAcquire: did it work?"}
    B -->|yes| C["Goes on"]
    B -->|no| D["Joins the queue and sleeps"]
    E["unlock()"] --> F["tryRelease: frees it"]
    F --> G["Wakes the first in the queue"]
    D -.-> G
    G --> B
```

### Why `compareAndSetState`

Two threads may arrive together, and both see 0. With "read, then write", both would enter. `compareAndSetState(0, 1)` does both things in a single step: it only writes 1 if it is still 0. One of them wins, and the other goes to the queue.

### Our lock has a defect

If the same thread calls `lock()` twice, it waits for itself, forever. I ran it, and the thread stayed in `WAITING`.

`ReentrantLock` solves this by keeping two more things: **who** has the lock, and **how many times**. The state becomes a counter:

| Call | State |
|---|---|
| `lock()` | 1 |
| `lock()` again, same thread | 2 |
| `unlock()` | 1: still locked |
| `unlock()` | 0: free |

### A gate: many pass together

A lock lets one in at a time. A gate, when it opens, lets everyone in. For this there are the `Shared` methods:

```java
class Gate {
    private static class Sync extends AbstractQueuedSynchronizer {
        protected int tryAcquireShared(int n) {
            return getState() == 1 ? 1 : -1;   // negative: wait
        }
        protected boolean tryReleaseShared(int n) {
            setState(1);
            return true;
        }
    }

    private final Sync sync = new Sync();

    void await() throws InterruptedException { sync.acquireSharedInterruptibly(1); }
    void open()                              { sync.releaseShared(1); }
}
```

With 5 threads waiting, none passed before `open()`, and the 5 passed after it.

### What the number means in each one

| Class | State |
|---|---|
| `ReentrantLock` | How many times the owner locked |
| `Semaphore` | How many permits are left |
| `CountDownLatch` | How much is left to reach zero |
| `ReentrantReadWriteLock` | Half for readers, half for the writer |

### In a thread dump

A line with `AbstractQueuedSynchronizer.acquire` means: this thread is in the queue of some lock. Look at the lines **below** it to find out which one, and at which point of your code.

## Trade-offs

- **Almost never write one**: look first at `Semaphore`, `CountDownLatch` and [the other ready-made tools](concurrency-utilities-executors-and-synchronizers). They are tested, and the reader already knows them.
- **Keep the `Sync` private**: if your class extends AQS directly, anyone can call `release` from outside and open the lock.
- **Our lock does not check who releases it**: any thread can call `unlock()`. `ReentrantLock` throws `IllegalMonitorStateException`.
- **The state is only one `int`**: if the condition to wait depends on more things, a `ReentrantLock` with a `Condition` is simpler.

## Documentation Links

- [AbstractQueuedSynchronizer — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/AbstractQueuedSynchronizer.html) — doc
- [AbstractQueuedSynchronizer.ConditionObject — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/AbstractQueuedSynchronizer.ConditionObject.html) — doc
- [ReentrantLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReentrantLock.html) — doc
- [Semaphore — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Semaphore.html) — doc
- [CountDownLatch — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/CountDownLatch.html) — doc
- [ReentrantReadWriteLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReentrantReadWriteLock.html) — doc
