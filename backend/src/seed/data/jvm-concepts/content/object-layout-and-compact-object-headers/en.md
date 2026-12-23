---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Know what a Java object really occupies in memory: the header every object carries, how alignment rounds its size up, and what compact object headers (default since JDK 27) change in that arithmetic.

## Use Cases

- Estimating the memory of a cache with millions of small entries before building it.
- Deciding whether to turn on `-XX:+UseCompactObjectHeaders` on JDK 25 or 26, and what to expect when upgrading to 27.
- Explaining why adding one `int` to a class sometimes costs nothing and sometimes costs 8 bytes per object.

## Deep Dive

### Header, fields, padding

In the 64-bit HotSpot JVM an ordinary object starts with a header of 96 bits (12 bytes), split in two words:

```
mark word   8 bytes   identity hash code, GC age, lock state
class word  4 bytes   compressed pointer to the class
fields      ...       reordered by the JVM to waste less space
padding     0 to 7    up to the next multiple of 8 bytes
```

An array adds 4 bytes for its length. So the size of an object is `header + fields`, rounded up to a multiple of 8. The rounding explains most surprises: a class with one `int` takes 12 + 4 = 16 bytes, and a class with two takes 12 + 8 = 20, which becomes 24.

### Compact object headers: 8 bytes instead of 12

JEP 450 folded the class pointer into the mark word. The pointer shrank from 32 to 22 bits, and the whole header became 64 bits. The feature was experimental in JDK 24, a product option in JDK 25 (JEP 519), and is the default layout since JDK 27 (JEP 534).

Bytes per object, measured on JDK 25 by allocating 100,000 of each and reading `ThreadMXBean.getCurrentThreadAllocatedBytes()`:

```
object                  default    -XX:+UseCompactObjectHeaders
new Object()            16         8
class { int }           16         16
class { long }          24         16
class { int, int }      24         16
class { int, int, int } 24         24
class { int, Object }   24         16
Integer                 16         16
Long                    24         16
byte[8]                 24         24
```

Two things stand out. The saving is 8 bytes or nothing, never the 4 bytes the header lost, because of the rounding. And some very common objects, such as `Integer`, do not shrink at all.

### Why 4 bytes matter

JEP 450 reports that many workloads have average objects of 32 to 64 bytes, so headers alone can take more than 20% of live data, and that early adopters typically saw live data drop by 10% to 20%. JEP 534 cites one SPECjbb2015 setup with 22% less heap and 8% less CPU time. Less memory per object also means more objects per cache line and fewer collections.

### Locks and hash codes live in the header too

The header is not only bookkeeping for the collector. Bacon and colleagues showed in 1998 that a few header bits are enough to lock an object that nobody disputes ("thin locks"), leaving a full monitor for the contended case. HotSpot's lightweight locking follows the same principle: two tag bits say whether the object is unlocked, lightly locked or owned by a monitor. The identity hash code is also stored there the first time you ask for it, which is why `System.identityHashCode` stays stable even when the collector moves the object.

## Trade-offs

- **Do not guess, measure**: whether a class gains depends on its fields. A quick check runs the same program twice:

  ```
  java -XX:+UseCompactObjectHeaders Size
  java -XX:-UseCompactObjectHeaders Size
  ```
- **There are limits**: the 22-bit class pointer needs compressed class pointers, which the JEP describes as enough for about four million classes. With heaps above 8 TB and a collector other than ZGC, JEP 450 turns the feature off.
- **Tools that assume a 12-byte header become wrong**: hand-made size calculators and code that reads fields by fixed `Unsafe` offsets need a review before the JDK 27 upgrade.
- **Fewer objects beats smaller objects**: a `Long[]` with a million distinct values still pays for each `Long`, and a `long[]` pays for none:

  ```java
  Long[] boxed = new Long[n];   // 4 bytes of reference + 24 (or 16) per value
  long[] plain = new long[n];   // 8 bytes per value
  ```

## Documentation Links

- [JEP 450: Compact Object Headers (Experimental)](https://openjdk.org/jeps/450): doc
- [JEP 519: Compact Object Headers](https://openjdk.org/jeps/519): doc
- [JEP 534: Compact Object Headers by Default](https://openjdk.org/jeps/534): doc
- [Bacon, Konuru, Murthy, Serrano, *Thin Locks: Featherweight Synchronization for Java* (PLDI 1998)](https://doi.org/10.1145/277650.277734): paper
- [Aleksey Shipilëv, JVM Anatomy Quark #24: Object Alignment](https://shipilev.net/jvm/anatomy-quarks/24-object-alignment/): article
- Scott Oaks, *Java Performance*, 2nd Edition (O'Reilly, 2020), Chapter 7 "Heap Memory Best Practices": book
