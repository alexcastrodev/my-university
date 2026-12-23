---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Find where a Java program spends CPU and allocates memory with async-profiler, read the result as a flame graph, and understand why a simpler sampling profiler can point at the wrong method.

## Use Cases

- A CPU-bound endpoint is slow and the code gives no hint of which part to optimize.
- The garbage collector runs too often and you want the call sites that produce the garbage.
- Two profilers disagree about the hottest method, and you need to know which one to believe.

## Deep Dive

### The profile that blames the wrong line

In 2010, Mytkowicz, Diwan, Hauswirth and Sweeney compared four popular Java profilers and found that they often disagreed about the hottest method. The cause was where they sampled. All four waited for the thread to reach a **yield point** (HotSpot says *safepoint*), and the compiler is free to leave those out of a loop that is short and does not allocate. The sample then lands on whatever comes after the loop.

Their example still works on JDK 25. `hot` does nearly all the work, and `cold` does nearly none:

```java
static int hot(int seed) {                       // a short counted loop over 700 ints
    int h = seed;
    for (int i = 0; i < data.length; i++) h = h * 31 + (data[i] ^ (h >>> 7));
    return h;
}
static int cold(int x) { return x + 1; }
static void loop() { for (int i = 0; ; i++) { acc += hot(i); acc += cold(i); } }
```

A home-made sampler that calls `thread.getStackTrace()` every 10 ms, against async-profiler on the same process:

```
getStackTrace()   loop 500 of 500 samples, hot 0
async-profiler    hot  99.60%
```

`getStackTrace` stops the thread at a safepoint, so it is the same trap. async-profiler interrupts the thread with a signal wherever it is and asks HotSpot for the stack at that instant.

### Taking a profile

```
asprof -d 30 -f cpu.html <pid>              # CPU, 30 seconds, interactive flame graph
asprof -d 30 -e alloc -f alloc.html <pid>   # who allocates
asprof -d 30 -e lock -f lock.html <pid>     # who waits for locks
```

It attaches to a running process, with no restart. For precise line numbers, start the JVM with `-XX:+UnlockDiagnosticVMOptions -XX:+DebugNonSafepoints`.

### Reading a flame graph

Brendan Gregg created the flame graph to make thousands of stacks fit on one screen. The rules are few:

- each box is a method, and the box below it is its caller;
- the **width** is the share of samples in which the method was on the stack;
- the horizontal order is alphabetical. **It is not time**;
- a wide box with nothing on top is where the CPU really is. A wide box covered by others only called them.

Take this method:

```java
static long handle(int i) {
    String n = normalize("order-" + i + "-pending");   // s.replaceAll("[^a-z]", "").toLowerCase()
    return score(n);
}
```

The profile, as percentages of all samples:

```
Hot.handle       96.9%   almost everything passes through here, but it does no work itself
  Hot.score      66.1%   flat top: this is the real work
  Hot.normalize  22.0%   covered by many thin regex boxes
```

`score` is the largest target. `normalize` is the interesting one, because no single box in it is wide: the cost is spread over `Pattern.compile`, `Matcher.find` and others. Only the parent shows the total.

### Follow the allocations

The `alloc` profile of the same program explains the regex:

```
25.12%  boolean[]
21.52%  int[]
 7.74%  java.util.regex.Pattern
 6.93%  java.util.regex.Matcher
```

A `Pattern` per call means that `replaceAll` compiles the expression every time. Keeping it in a constant took `normalize` from 158 to 107 ns and from 1112 to 312 bytes per call:

```java
private static final Pattern NOT_LETTER = Pattern.compile("[^a-z]");
static String normalize(String s) { return NOT_LETTER.matcher(s).replaceAll("").toLowerCase(); }
```

## Trade-offs

- **A CPU profile does not see waiting**: a thread blocked on a query uses no CPU and disappears from the graph. For latency, use the wall-clock mode:

  ```
  asprof -d 30 -e wall -t -f wall.html <pid>
  ```
- **Production needs permissions**: capturing kernel stacks on Linux requires `kernel.perf_event_paranoid=1` or lower and `kernel.kptr_restrict=0`, and containers are often stricter. Without that, you get the Java part only.
- **Few samples lie**: the default is one sample every 10 ms of CPU, so a method that shows up in 3 of 600 samples is noise. Record for longer before drawing conclusions about thin boxes.
- **Do not trust, verify**: the paper calls a profile *actionable* when optimizing the method it points to really makes the program faster. Change one thing, then measure again.
- **Java Flight Recorder is still a good default**: it ships with the JDK and records far more than stacks. async-profiler adds native frames and precise attribution, and it can write the same `.jfr` format.

## Documentation Links

- [async-profiler](https://github.com/async-profiler/async-profiler): doc
- [async-profiler: Profiling modes](https://github.com/async-profiler/async-profiler/blob/master/docs/ProfilingModes.md): doc
- [Mytkowicz, Diwan, Hauswirth, Sweeney, *Evaluating the Accuracy of Java Profilers* (PLDI 2010)](https://plv.colorado.edu/papers/mytkowicz-pldi10.pdf): paper
- [Brendan Gregg, *The Flame Graph* (Communications of the ACM, 2016)](https://doi.org/10.1145/2909476): paper
- [Brendan Gregg: Flame Graphs](https://www.brendangregg.com/flamegraphs.html): article
