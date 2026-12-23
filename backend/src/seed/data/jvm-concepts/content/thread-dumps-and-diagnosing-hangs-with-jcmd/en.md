---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Diagnose a Java process that is stuck or burning CPU using only `jcmd`: take a thread dump, read the lines that matter, recognize a deadlock, and know which dump shows virtual threads.

## Use Cases

- A service stops answering but the process is alive and the CPU is idle.
- One core sits at 100% and nobody knows which code is running.
- An application on virtual threads hangs, and the classic thread dump looks perfectly healthy.

## Deep Dive

### Taking the dump

```
jcmd                              # lists the Java processes and their ids
jcmd <pid> Thread.print -l        # every platform thread; -l adds java.util.concurrent locks
```

Take three dumps, about ten seconds apart. One dump shows where the threads are. Three show who is not moving, and that is the question when something hangs.

### Reading one thread

```
"transfer-1" #25 [27139] prio=5 os_prio=31 cpu=0.20ms elapsed=2.06s ... waiting for monitor entry
   java.lang.Thread.State: BLOCKED (on object monitor)
        at Dead.lambda$main$0(Dead.java:7)
        - waiting to lock <0x0000007024017c80> (a java.lang.Object)
        - locked <0x0000007024017c70> (a java.lang.Object)
```

Three things carry most of the information:

- **The state.** `BLOCKED` waits to enter a `synchronized` block. `WAITING` and `TIMED_WAITING` are parked: on a `ReentrantLock`, a queue, a future or `sleep`. `RUNNABLE` is running or ready to run, and it also covers a thread blocked inside a native socket read.
- **`cpu` against `elapsed`.** A thread that spent 0.20 ms of CPU in 2 seconds is waiting. One with `cpu=2039.33ms elapsed=2.05s` has kept a whole core busy since it started: that is your 100%.
- **The addresses.** The id in `waiting to lock` is the same id that appears in `locked` on the thread that holds it. Following that chain leads to the culprit.

An idle pool is full of `WAITING` threads, and that is normal. Look for what is different: many threads stopped on the same address, or a request thread in the same frame in all three dumps.

### Deadlock

Two threads take the same two locks in opposite orders:

```java
new Thread(() -> { synchronized (A) { pause(); synchronized (B) { } } }, "transfer-1").start();
new Thread(() -> { synchronized (B) { pause(); synchronized (A) { } } }, "transfer-2").start();
```

The JVM finds the cycle and prints it at the end of the dump:

```
Found one Java-level deadlock:
"transfer-1":
  waiting to lock monitor (object 0x0000007024017c80), which is held by "transfer-2"
"transfer-2":
  waiting to lock monitor (object 0x0000007024017c70), which is held by "transfer-1"
```

In 1971, Coffman, Elphick and Shoshani listed the four conditions that must hold together for a deadlock: mutual exclusion, hold and wait, no preemption, and circular wait. Breaking one is enough. In application code the usual choice is the last one: always take the locks in the same global order.

```java
Account first = from.id() < to.id() ? from : to;
Account second = first == from ? to : from;
synchronized (first) { synchronized (second) { transfer(from, to, amount); } }
```

### Virtual threads need the other dump

`Thread.print` lists platform threads only. In a test with two deadlocks, one between platform threads and one between virtual threads, it reported "Found 1 deadlock" and never mentioned the virtual ones. They appear in the newer dump:

```
jcmd <pid> Thread.dump_to_file -format=json /tmp/threads.json
```

```json
{ "tid": "28", "virtual": true, "name": "v-order-1", "state": "WAITING",
  "parkBlocker": { "object": "java.util.concurrent.locks.ReentrantLock$NonfairSync@6d8dd164" },
  "stack": [ "...", "Dead.lambda$main$2(Dead.java:10)", "..." ] }
```

When it arrived with virtual threads (JEP 444), this format had no lock information. JDK 25 added it: `blockedOn`, `parkBlocker` and `monitorsOwned`. It still does not search for cycles, so you match the identifiers yourself.

## Trade-offs

- **`Thread.print` stops the application while it collects**: usually for milliseconds, longer with thousands of threads. `Thread.dump_to_file` does not pause it, so the threads are captured at slightly different moments and two of them can look inconsistent.
- **A dump is a photograph, not a profile**: it finds what is stuck, not what is slow. For "where does the time go", use a sampling profiler.
- **Automatic detection has the same blind spot**: `ThreadMXBean.findDeadlockedThreads()` ignores cycles of virtual threads.

  ```java
  long[] ids = ManagementFactory.getThreadMXBean().findDeadlockedThreads();
  // null does not prove there is no deadlock if the application uses virtual threads
  ```
- **Dumps can leak data**: thread names often carry user ids or URLs. Treat the file like a log before attaching it to a public ticket.
- **Names are what make a dump readable**: `pool-3-thread-7` says nothing. Give every pool a `ThreadFactory` with a name.

## Documentation Links

- [The jcmd Command, JDK 25](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html): doc
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444), section on observing virtual threads: doc
- [JDK-8356870: updates to Thread.dump_to_file](https://bugs.openjdk.org/browse/JDK-8356870): issue
- [Coffman, Elphick, Shoshani, *System Deadlocks* (ACM Computing Surveys, 1971)](https://doi.org/10.1145/356586.356588): paper
- [Brian Goetz et al., *Java Concurrency in Practice* (Addison-Wesley, 2006)](https://jcip.net/), Chapter 10 "Avoiding Liveness Hazards": book
