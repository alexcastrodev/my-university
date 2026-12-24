---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`OutOfMemoryError` has several causes, and increasing `-Xmx` only solves one of them. This lesson shows how to read the message, find what is occupying the memory and prepare the application so that the error leaves clues.

## Use Cases

- Find a memory leak in production.
- Decide between increasing the memory and correcting the code.
- Avoid an application that stays alive, but no longer works.

## Deep Dive

I ran everything with JDK 25.

### Read the end of the message

| Message | What ended | Where to look |
|---|---|---|
| `Java heap space` | the heap | a leak or a small heap |
| `Requested array size exceeds VM limit` | an array too large for Java | the calculation of the size |
| `Cannot reserve ... direct buffer memory` | memory outside the heap | network buffers, `-XX:MaxDirectMemorySize` |
| `Metaspace` | the space of the classes | code that generates classes without stopping |

I provoked the four. Increasing `-Xmx` helps only in the first one, and only if it is not a leak.

If the process disappears **without** a message, it was probably the system or the container that killed it: look for `OOMKilled` (see `native-memory-and-footprint`).

### The error may not bring the application down

I made a secondary thread use all the memory:

```
Exception in thread "worker" java.lang.OutOfMemoryError: Java heap space
```

The thread died, and the application **stayed alive**, with exit code 0 at the end. In production, this means a server that answers "healthy" without the thread that processes the queue. With `-XX:+ExitOnOutOfMemoryError`, the process ends with code 3, and the orchestrator starts another one.

Use the two options in production:

```
-XX:+ExitOnOutOfMemoryError
-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps
```

### First look: the histogram

I created a cache that never removes sessions and asked:

```bash
jcmd <pid> GC.class_histogram | head
```

```
 num     #instances         #bytes  class name
   1:        608519       14783032  [B
   2:        608441       14602584  java.lang.String
   3:        301016        9632512  java.util.HashMap$Node
   4:        300000        7200000  Leak$Session
```

The first ones are almost always texts (`[B` are the bytes of the `String`). Look for the first class that is **yours**: 300,000 sessions. Repeat after some minutes. What only grows is the suspect.

### Second look: the dump

```bash
jcmd <pid> GC.heap_dump /tmp/heap.hprof
```

Open it in Eclipse MAT or in VisualVM. Two ideas are enough to start:

- **Retained size:** how much memory would be free if this object disappeared. Order by it.
- **Path to the root:** who is holding the object. Here, it is the `static` field `cache`.

### The usual causes

- A `static` map used as a cache, without a limit. Use Caffeine with a maximum size.
- A `ThreadLocal` without `remove()` in a pool.
- A listener that is registered and never removed.
- A query without a limit that loads the whole table. This one is not a leak: it is a peak.

## Trade-offs

- **The dump pauses the application** and has the size of the memory in use. Take the server out of the traffic first.
- **The dump contains personal data and passwords.** Treat the file as you treat the database.
- **The histogram also pauses,** because it does a collection first. It is short, but do not leave it in a loop.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 7 "Heap Memory Best Practices", "Heap Analysis" section, pp. 203-215 — book
- [jcmd — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html) — doc
- [OutOfMemoryError — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/OutOfMemoryError.html) — doc
- [Eclipse Memory Analyzer (MAT)](https://eclipse.dev/mat/) — doc
