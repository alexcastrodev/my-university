---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

The `java.lang` package is always available, without `import`. This lesson shows four of its types that solve everyday problems:

| Type | For |
|---|---|
| `ProcessBuilder` | Running another program |
| `AutoCloseable` | Closing things without forgetting |
| `Comparable` | Saying the natural order of a type |
| `StackWalker` | Knowing who called a method |

The first one has the worst trap. I ran a command that writes 5 MB, and waited for it to end without reading anything: **it never ended**.

## Use Cases

- Calling `git`, `ffmpeg` or a script from inside Java.
- Closing files, connections and your own resources.
- Making a type of yours work with `sort` and `TreeSet`.

## Deep Dive

I ran everything with Java 25.

### Running a command

```java
var process = new ProcessBuilder("git", "log", "--oneline")
        .redirectErrorStream(true)      // errors together with the output
        .start();

String output = new String(process.getInputStream().readAllBytes());
int code = process.waitFor();           // 0 means that it worked
```

**Read first, and wait later.** What the command writes is kept in a space of limited size until you read it. When it fills up, the command stops and waits for you, while you wait for it. The size depends on the system: Linux usually has 64 KB, and in my test about 1 MB fitted. That is why this may work on your machine and get stuck in production.

If you do not want the output, throw it away with `redirectOutput(Redirect.DISCARD)`.

### With a time limit

```java
if (!process.waitFor(10, TimeUnit.SECONDS)) {
    process.destroyForcibly();
}
```

Without this, a stuck command holds your thread forever.

### Never build the command with text from outside

```java
String file = "x; echo INVADED";      // came from the user

new ProcessBuilder("echo", file);              // prints: x; echo INVADED
new ProcessBuilder("sh", "-c", "echo " + file); // runs the second command
```

I ran both. In the list form, the text is only an argument. With `sh -c`, the user runs whatever they want on your server.

### Closing without forgetting

```java
class Connection implements AutoCloseable {
    @Override public void close() { System.out.println("closed"); }
}

try (var c = new Connection()) {
    use(c);
}   // closed, even with an exception
```

Any class with `AutoCloseable` works in the `try`. I opened `a` and then `b`, and made the body **and** both `close()` fail:

1. `b` closes first, and `a` later: the opposite order.
2. The exception that comes out is the one of the body.
3. The other two are kept in `getSuppressed()`. Nothing is lost.

### The natural order

```java
record Version(int major, int minor) implements Comparable<Version> {
    @Override public int compareTo(Version other) {
        return Comparator.comparingInt(Version::major)
                .thenComparingInt(Version::minor)
                .compare(this, other);
    }
}
```

Never write `return this.major - other.major`: with large numbers the subtraction overflows and the order comes out wrong. See [equals and compareTo](equals-vs-compareto).

### Who called me?

```java
static String whoCalled() {
    return StackWalker.getInstance()
            .walk(frames -> frames.skip(1).findFirst())
            .map(f -> f.getClassName() + "." + f.getMethodName())
            .orElse("nobody");
}
```

It is good for logs and diagnostics. The common way, creating an exception to read its stack, copies the **whole** stack. `StackWalker` stops at the first one:

| Depth of the stack | `StackWalker` | `new Throwable()` |
|---|---|---|
| 10 | 0.8 µs | 3.4 µs |
| 200 | **0.7 µs** | 20 µs |

## Trade-offs

- **A command or a library**: each command is a new process, and needs to be installed on the server. If there is a Java library, prefer it.
- **One natural order per type**: if there are several equally good, do not implement `Comparable`. Pass a `Comparator` to whoever sorts.
- **`close()` may be called twice**: make the second time do nothing.
- **Code that changes its behaviour according to who called is a surprise**: use `StackWalker` only to inform.

## Lab

In this lab you get three small classes with empty methods and must complete them so that two `java.lang` contracts really work: `Comparable`, which gives a type a natural ordering, and `AutoCloseable`, which makes it usable in try-with-resources. The core idea is to see that implementing the interface is not enough: the contract (the sign of `compareTo`, an idempotent `close()`) is what makes the rest of the platform, such as `sort` and `try`, work with your type.

**The scenario**

Money values must be sorted and pooled connections must be closed safely. The concept also covers `StackWalker` and `ProcessBuilder`, but this lab focuses on the two pieces that are easiest to test.

- `Money.java`: holds a currency (`currency`) and an amount in cents (`amountCents`) and declares `Comparable<Money>`. `equals`, `hashCode` and `toString` are already done.
- `PooledConnection.java`: declares `AutoCloseable`, has an `id` and a closed or open state.
- `ConnectionUtils.java`: brings the two together, sorting lists of `Money` and (in the challenge) using a connection that is always closed.

**What you will do, step by step**

1. **Give money a natural ordering (TODO-00).** In `Money.compareTo()`, compare by `amountCents` only, ignoring the currency in this exercise. Return negative, zero or positive as `Comparable` requires. The hint is `Long.compare(a, b)`, which avoids the overflow risk of a subtraction.
2. **Implement the connection state (TODO-01 and TODO-02).** `isClosed()` returns whether the connection has been closed. `close()` marks it closed and must be safe to call twice, without throwing. This matters because try-with-resources and the caller's own code can end up closing the same resource.
3. **Sort without mutating (TODO-03).** In `ConnectionUtils.sortedByAmount()`, return a NEW list with the same `Money` objects in ascending natural order, without changing the list you received.

**How you know you are done**

`mvn test` is all green. You should be able to explain why `compareTo` and `equals` differ here (one ignores the currency, the other does not) and why closing twice must not fail.

**Optional challenges**

- **TODO-04:** implement `ConnectionUtils.openAndUse()` with try-with-resources: get the connection from the `Supplier`, pass it to the `Consumer` and guarantee it is closed even if the action throws.

**Prerequisites:** basic Java syntax and familiarity with generics.

**How to run it:** clone the repository, go into `java-concepts/java-lang-essential-utility-types` and run `mvn test` (or, from the root, `mvn -pl java-concepts/java-lang-essential-utility-types test`). The pending methods throw `UnsupportedOperationException("Not implemented yet.")` and carry a `TODO-NN` comment, so the red tests show what is left.

## Documentation Links

- [Comparable — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Comparable.html) — doc
- [AutoCloseable — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/AutoCloseable.html) — doc
- [Closeable — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/io/Closeable.html) — doc
- [StackWalker — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/StackWalker.html) — doc
- [ProcessBuilder — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ProcessBuilder.html) — doc
- [Process — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Process.html) — doc
