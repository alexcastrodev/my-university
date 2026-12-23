---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Understand how the JIT compiler decides that an object never needs to exist: what "escaping" means, how scalar replacement turns a `new` into a couple of registers, and which small code changes silently bring the allocation back.

## Use Cases

- Deciding whether a small record, an `Optional` or a boxed `Integer` in a hot method is really worth removing by hand.
- Explaining why an allocation profile shows nothing for a method full of `new`, or shows a lot for one that looks harmless.
- Reading benchmark results: a loop that measures 0 bytes per call is measuring the optimizer, not the allocator.

## Deep Dive

### What it means for an object to escape

An object **escapes** when something outside the compiled method (or outside its thread) could see it: it is stored in a static field or in another escaping object, returned, or passed to a method the compiler cannot look into. Choi and colleagues described the analysis for Java in 1999, with two payoffs: an object that never leaves its method does not need the heap, and an object that never leaves its thread does not need its lock.

HotSpot's C2 compiler uses the first result for **scalar replacement**. It does not move the object to the stack: it deletes the object and keeps its fields as separate local values.

```java
record Point(int x, int y) { int sum() { return x + y; } }

static int local(int i) {
    return new Point(i, i + 1).sum();   // after C2: i + (i + 1), no object at all
}
```

### Measuring it

`ThreadMXBean` counts the bytes the current thread allocates, which is enough to see the optimization happen:

```java
var threads = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
long before = threads.getCurrentThreadAllocatedBytes();
for (int i = 1; i <= 10_000_000; i++) acc += local(i);
System.out.println((threads.getCurrentThreadAllocatedBytes() - before) / 1e7);
```

Measured on JDK 25 (arm64), after a warm-up, with and without `-XX:-DoEscapeAnalysis`:

```
method                                     default     analysis off
local     object used only here            0 bytes     24 bytes per call
passed    object given to an inlined call  0 bytes     (not measured)
sync      synchronized on a local object   0 bytes     (not measured)
escapes   object stored in a static field  24 bytes    24 bytes per call
```

### One rare branch is enough to lose it

C2's analysis does not follow the control flow. It asks "does this object escape anywhere in the method?", so a branch that runs once in 1024 calls counts as much as one that always runs:

```java
static int rare(int i) {
    Point p = new Point(i, i + 1);
    if ((i & 1023) == 0) sink = p;      // escapes here, almost never
    return p.sum();
}
// 24 bytes on every call, not on 1 call in 1024
```

Copying the object inside the branch gives the compiler what it needs. The original never escapes, and only the copy is allocated:

```java
static int rareCopy(int i) {
    Point p = new Point(i, i + 1);
    if ((i & 1023) == 0) sink = new Point(p.x(), p.y());
    return p.sum();
}
// 0.02 bytes per call on average: 24 bytes, once every 1024 calls
```

This is the problem Stadler, Würthinger and Mössenböck attacked in 2014 with **partial escape analysis**: the decision is taken per branch, and the object is created only on the path where it escapes. They built it in the Graal compiler and reported up to 58.5% less allocated memory and up to 33% better performance, both on the same benchmark (ScalaDaCapo factorie). On the DaCapo suite the average was a much smaller 2.2%, so the gain depends on how much the code relies on small abstractions.

### Merges: a case newer JDKs fixed

Until JDK 21, choosing between two objects also defeated C2, because after the `if` the compiler no longer knew which allocation it was looking at:

```java
static int merge(int i) {
    Point p = (i & 1) == 0 ? new Point(i, 1) : new Point(1, i);
    return p.sum();
}
// JDK 21: 24 bytes per call      JDK 24 and 25: 0 bytes
```

The change behind it (JDK-8287061) shipped in JDK 22.

## Trade-offs

- **It depends on inlining**: if the callee is not inlined, the object has to exist to be passed. The same method goes from 0 to 24 bytes per call when inlining is forbidden:

  ```
  java -XX:CompileCommand=dontinline,Demo::read Demo    # passed: 24 bytes per call
  ```
- **An index the compiler cannot resolve keeps the array alive**: scalar replacement needs to know which element each access touches.

  ```java
  int[] t = new int[8];
  t[i & 7] = i;        // unknown index: the 48 byte array is really allocated
  return t[3];
  ```
- **It only exists in optimized code**: the interpreter and C1 allocate normally, so a cold path or the first seconds of a service pay the full price.
- **It is an optimization, not a guarantee**: no compiler message tells you it stopped working. If a hot path relies on it, watch allocation with a profiler instead of trusting the source code.
- **Contorting code for it rarely pays**: allocation in the young generation is cheap. Write the clear version first, and only restructure a method that an allocation profile points to.

## Documentation Links

- [Choi, Gupta, Serrano, Sreedhar, Midkiff, *Escape Analysis for Java* (OOPSLA 1999)](https://doi.org/10.1145/320384.320386): paper
- [Stadler, Würthinger, Mössenböck, *Partial Escape Analysis and Scalar Replacement for Java* (CGO 2014)](https://ssw.jku.at/Research/Papers/Stadler14/Stadler2014-CGO-PEA.pdf): paper
- [Aleksey Shipilëv, JVM Anatomy Quark #18: Scalar Replacement](https://shipilev.net/jvm/anatomy-quarks/18-scalar-replacement/): article
- [JDK-8287061: scalar replaced objects in allocation merges](https://bugs.openjdk.org/browse/JDK-8287061): issue
