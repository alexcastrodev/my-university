---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Write the intermediate operation that the Stream API does not have, and use the ready-made ones knowing where they fail. The Collector customizes the **end** of the stream; the Gatherer customizes the **middle**. Final since Java 24 (JEP 485).

## Use Cases

- Removing repeated items by one field, and not by the whole object.
- Grouping neighbors: sessions of a user, runs of consecutive days.
- Calling a service for each element, with a limit of simultaneous calls.

## Deep Dive

### The ready-made ones

```java
Stream.of(1, 2, 3, 4, 5).gather(Gatherers.windowFixed(2));      // [1,2] [3,4] [5]
Stream.of(10, 20, 30, 40).gather(Gatherers.windowSliding(3));   // [10,20,30] [20,30,40]
Stream.of(1, 2, 3).gather(Gatherers.scan(() -> 0, Integer::sum)); // 1, 3, 6
```

A detail of `windowSliding`: with fewer elements than the window, it delivers **one incomplete window**. `Stream.of(1, 2)` with a window of 3 gives `[[1, 2]]`. A moving average that divides by 3 without checking the size gets this case wrong.

### Your own, in three parts

```java
static <T, K> Gatherer<T, ?, T> distinctBy(Function<? super T, ? extends K> key) {
    return Gatherer.ofSequential(
        HashSet<K>::new,                                              // state, one per execution
        Gatherer.Integrator.ofGreedy((seen, x, out) ->
            !seen.add(key.apply(x)) || out.push(x)));                 // repeated: do nothing, continue
}

Stream.of("Ana", "ana", "Rui", "RUI", "Eva").gather(distinctBy(String::toLowerCase)).toList();
// [Ana, Rui, Eva]
```

The **integrator** receives the state, the element and the output. `push` sends an element forward, as many times as you want, including none. The returned boolean means "I can receive more".

The third part is the **finisher**, for what was left in the state:

```java
static <T> Gatherer<T, ?, List<T>> chunkWhile(BiPredicate<T, T> same) {
    class State { List<T> current = new ArrayList<>(); }
    return Gatherer.ofSequential(
        State::new,
        Gatherer.Integrator.ofGreedy((st, x, out) -> {
            boolean more = true;
            if (!st.current.isEmpty() && !same.test(st.current.getLast(), x)) {
                more = out.push(List.copyOf(st.current));
                st.current = new ArrayList<>();
            }
            st.current.add(x);
            return more;
        }),
        (st, out) -> { if (!st.current.isEmpty()) out.push(List.copyOf(st.current)); });
}

Stream.of(1, 2, 3, 7, 8, 12).gather(chunkWhile((a, b) -> b == a + 1)).toList();
// [[1, 2, 3], [7, 8], [12]]
```

Without the finisher, `[12]` disappears in silence. Always test with the last group.

### Stopping early

`takeWhile` leaves out the element that made it stop. To include it:

```java
static <T> Gatherer<T, ?, T> takeUntil(Predicate<T> stop) {
    return Gatherer.ofSequential((_, x, out) -> out.push(x) && !stop.test(x));
}

Stream.of("a", "b", "END", "c").gather(takeUntil("END"::equals)).toList();
// [a, b, END]
```

Return what `push` returned. When it is `false`, nobody ahead wants any more.

`ofGreedy` declares that this integrator never stops **by its own decision**, and lets the stream skip checks. `takeUntil` decides to stop, so it does not use it.

### `mapConcurrent`: calls with a limit

100 calls of 100 ms each:

| | Time |
|---|---|
| `map` | 10.10 s |
| `mapConcurrent(10, ...)` | **1.08 s** |
| `mapConcurrent(50, ...)` | 0.24 s |
| `parallelStream().map` (14 processors) | 0.81 s |

```java
List<Price> prices = ids.stream()
    .gather(Gatherers.mapConcurrent(10, id -> client.price(id)))
    .toList();
```

It uses virtual threads and **keeps the order**. You choose the limit by what the other side can take. `parallelStream` gives a number that depends on the machine, and occupies the common pool, which the whole application shares.

Three behaviors to know:

- **One slow call holds the others.** As the order is kept, the results wait for the one in front, and the window does not advance. With the first call taking 3 s and the other 99 taking 100 ms, the total went from 1.1 to **3.9 s**.
- **An error cancels the others.** With a failure in call 5, 13 had started and 3 were interrupted. The exception arrives without wrapping. The ones already completed are not undone.
- **It starts more than you use.** With `findFirst()`, 10 calls started to use one. If the call costs money or changes something, this matters.

### It is not for CPU work

200,000 short calculations, about 8 µs each:

| | Time |
|---|---|
| sequential | 1,615 ms |
| `parallelStream` | **179 ms** |
| `mapConcurrent(8, ...)` | 1,501 ms |

Creating a virtual thread for each short calculation consumes the gain. Waiting for the network: `mapConcurrent`. Calculating: `parallelStream`.

### In a parallel stream

A gatherer made with `ofSequential` works correctly inside a parallel stream: that stage runs in order, and the others stay parallel. The same calculation followed by `windowFixed(100)` took 162 ms.

What breaks is state **outside** the gatherer:

```java
var seen = new HashSet<Integer>();                          // shared: wrong
Gatherer.of((_, x, out) -> !seen.add(x) || out.push(x));
```

Over 200 parallel runs that should count 1,000 elements, it counted from 1,000 to **2,133**, and never threw an exception. The state goes in the initializer.

`Gatherer.of` with an initializer also accepts a **combiner**, to join the state of two parts. Write one only if you have measured that you need it.

### The cost

5 million elements, already warmed up:

| | Time |
|---|---|
| `map(i -> i + 1)` | 29 to 33 ms |
| the same thing as a gatherer | 36 to 59 ms |
| `windowFixed(1000)` | 16 to 25 ms |
| a `for` with `subList` | 8 to 9 ms |

It is a few nanoseconds per element. It does not matter when there is any real work, but do not rewrite `map` and `filter` as gatherers.

## Trade-offs

- **A `for` is often clearer** for logic with state used only once. The gatherer is worth it when it gets a name and is reused: `chunkWhile` reads better than ten lines in the middle of a method.
- **For a list that is already in memory**, dividing into batches with `subList` is simpler and copies less.
- **`mapConcurrent` or structured concurrency?** The first is for the same call over many items. For different calls (user + orders), use `structured-concurrency`.
- **There is no timeout or retry** in `mapConcurrent`. Put them inside the function, in the HTTP client.
- **The debugger helps little** in the middle of a stream. Test the gatherer on its own: empty, one element, and the last incomplete group.

## Documentation Links

- [JEP 485: Stream Gatherers](https://openjdk.org/jeps/485) - doc
- [Java SE 25: Stream Gatherers](https://docs.oracle.com/en/java/javase/25/core/stream-gatherers.html) - doc
- [Gatherers, Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Gatherers.html) - doc
