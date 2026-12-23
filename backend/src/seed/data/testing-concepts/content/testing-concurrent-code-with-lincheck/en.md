---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Test code used by several threads without depending on luck. A race condition can appear once in 20,000 executions. Lincheck controls the order in which the threads advance, looks for the order that breaks the code, and shows it step by step.

## Use Cases

- Two purchases at the same time sell the same last unit.
- A concurrency bug appears in production and nobody can reproduce it.
- Proving that a correction of a race works, and not only that it "stopped happening".

## Deep Dive

### A race that hides well

```java
public class Stock {
    private final ConcurrentHashMap<String, Integer> items = new ConcurrentHashMap<>();

    public boolean take(String sku) {
        int left = items.getOrDefault(sku, 0);
        if (left == 0) return false;
        items.put(sku, left - 1);
        return true;
    }
}
```

Each operation of the map is safe. The **sequence** is not: between the `getOrDefault` and the `put`, another thread can read the same value.

### The common test almost always passes

A test with one unit in stock and two threads, repeated 20,000 times, in four executions:

| Execution | Failures in 20,000 |
|---|---|
| 1 | 3 |
| 2 | 1 |
| 3 | **0** |
| 4 | 1 |

It took almost 3 seconds each time, and in one of them it approved the wrong code. In a pipeline, this becomes a test that "fails sometimes", and someone ends up disabling it.

### The same test with Lincheck

```java
@Test
void oneUnitIsSoldOnce() {
    Lincheck.runConcurrentTest(() -> {
        var stock = new Stock();
        stock.add("a", 1);
        var sold = new AtomicInteger();
        Runnable buy = () -> { if (stock.take("a")) sold.incrementAndGet(); };
        var t1 = new Thread(buy);
        var t2 = new Thread(buy);
        t1.start(); t2.start();
        join(t1); join(t2);              // join() without the checked exception
        assertEquals(1, sold.get());
    });
}
```

In 1 second it found the failure and printed the order that causes it. Summarized:

```
expected: <1> but was: <2>
The following interleaving leads to the error:

Thread 1                                    Thread 2
items.getOrDefault("a", 0): 1
items.put("a", 0): 1
  switch
                                            items.getOrDefault("a", 0): 1
                                            items.put("a", 0)
```

Thread 1 stopped in the middle of the `put`, and thread 2 still read 1. It is no longer a guess: it is a sequence to be read.

### The correction

```java
public boolean take(String sku) {
    boolean[] ok = {false};
    items.computeIfPresent(sku, (k, left) -> {
        ok[0] = left > 0;
        return left > 0 ? left - 1 : left;
    });
    return ok[0];
}
```

`computeIfPresent` reads and writes in a single atomic operation for that key. The same test passed in 0.9 seconds.

### How it works

Lincheck instruments the code and controls which thread runs at each access to shared memory. Instead of waiting for the operating system to produce a bad order, it tries different orders, up to a limit. This technique is called **bounded model checking**. According to the paper, the tool found new bugs in known libraries, including a race in the Java standard library itself.

### Setting it up

```xml
<dependency>
  <groupId>org.jetbrains.lincheck</groupId>
  <artifactId>lincheck</artifactId>
  <version>4.0</version>
  <scope>test</scope>
</dependency>
```

On JDK 21 or later, add `-XX:+EnableDynamicAgentLoading` to the test JVM, because the tool installs an agent during the execution. The package changed in version 3: older examples use `org.jetbrains.kotlinx.lincheck`.

### And jcstress?

It is the tool of the OpenJDK for the lowest level: `volatile`, reordering, visibility. Use it if you write your own lock-free structure. For application code, Lincheck is simpler and shows the path to the failure.

## Trade-offs

- **It is for small pieces.** Two or three threads and a few operations. The number of orders grows very fast.
- **The code must be deterministic apart from the threads.** Time, random numbers and network inside the test get in the way.
- **Passing is not a proof.** The search has a limit. It is much stronger than a loop, but it does not cover every possible order.
- **It does not see the database.** A race between two transactions is solved by isolation, locks or constraints (see `postgresql-mvcc-vacuum-and-isolation-levels`).
- **Not sharing is cheaper than testing.** Immutable objects and one owner per piece of data avoid the problem.

## Documentation Links

- [Lincheck: repository and documentation](https://github.com/JetBrains/lincheck) - doc
- [Java SE 25: ConcurrentHashMap](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html) - doc
- [jcstress: Java Concurrency Stress tests](https://github.com/openjdk/jcstress) - doc
- [Koval et al., "Lincheck: A Practical Framework for Testing Concurrent Data Structures on JVM", CAV 2023](https://doi.org/10.1007/978-3-031-37706-8_8) - paper
