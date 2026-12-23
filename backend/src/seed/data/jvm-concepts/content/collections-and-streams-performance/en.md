---
version: 1.1
updatedAt: 2026-12-23
---
## Objective

Understand three performance-relevant defaults in the Java Collections and Streams APIs: why collections are unsynchronized by default, why sizing a collection up front matters, and why a chain of `Stream` operations processes far less data than it looks like it does.

## Use Cases

- Deciding between `Collections.synchronizedList()` and a plain `ArrayList` for a collection that's currently single-threaded but might not stay that way.
- Explaining why constructing a `HashMap` or `ArrayList` with an accurate initial capacity measurably reduces GC pressure on a hot path.
- Understanding why chaining several `Stream.filter()` calls followed by `findFirst()` can be dramatically cheaper than it looks, instead of assuming each filter scans the whole collection.

## Deep Dive

### Unsynchronized by default, on purpose

Almost every Java collection class is unsynchronized by default — `Hashtable`, `Vector`, and their relatives are the historical exceptions, dating from before the Collections Framework existed, when Java tried to make thread safety the default. That approach turned out to cost real performance even when nothing was actually contending for the lock, so every collection class added since has defaulted the other way: fast and unsynchronized, with `Collections.synchronizedList()` and friends available when you actually need the safety. Measured single-threaded, the gap between an unsynchronized method call, a `synchronized` one, and a CAS-based one is a handful of nanoseconds — real, but usually dwarfed by everything else a typical request does. The actual decision isn't really about that gap: it's whether the collection might ever be touched by more than one thread, now or later.

### Sizing matters because collections are backed by arrays

An `ArrayList` is, underneath, an `Object[]`. A `HashMap` is an array of entries indexed by hash. When a constructor accepts an initial size, the collection is backed by an array, and getting the size roughly right avoids work.

An `ArrayList` with no size starts empty, goes to 10 on the first `add`, and grows by about 50% each time it fills (10, 15, 22, 33, 49). Each growth allocates a new array and copies everything. `StringBuilder` and `ByteArrayOutputStream` roughly double instead, and pay the same kind of cost.

### The number in `new HashMap<>(100)` is not what it seems

In `ArrayList`, the number is how many elements fit. In `HashMap`, it is the **size of the table**, which grows when it is 75% full. I asked for 100 and put in 100:

- `new HashMap<>(100)`: a table of 128, which grew to 256 on the way. The resize that you wanted to avoid happened.
- `HashMap.newHashMap(100)`, since Java 19: a table of 256 from the beginning.

| 1 million elements | Without size | `new HashMap<>(n)` / `new ArrayList<>(n)` | `HashMap.newHashMap(n)` |
|---|---|---|---|
| `ArrayList` | 8 ms | **3.6 ms** | |
| `HashMap` | 14 ms | 12 ms | **10 ms** |

The gain is real, and small in absolute terms: 4 ms in a million elements. Do it when you already know the size, and do not go out changing code for it.

### Streams are lazy — a filter chain does less work than it looks like

```java
Stream<String> stream = symbols.stream();
Optional<String> t = stream
    .filter(s -> s.charAt(0) != 'A')
    .filter(s -> s.charAt(1) != 'A')
    .filter(s -> s.charAt(2) != 'A')
    .filter(s -> s.charAt(3) != 'A')
    .findFirst();
```

Each `filter()` call does not scan anything: it only adds a step to the pipeline. No comparison happens until `findFirst()` asks for a value, and then the elements go through **one at a time**, only as far as needed. If the first filter refuses one, it takes the next, and nothing goes down.

The other way would be to build a new list after each filter. I counted how many elements each filter examined, over the 456,976 four-letter combinations, in order, until finding `BBBB`:

| Filter | With the stream | With a list at each step |
|---|---|---|
| 1st | 18,280 | 456,976 |
| 2nd | 704 | 439,400 |
| 3rd | 28 | 422,500 |
| 4th | 2 | 406,250 |

## Trade-offs

- **`synchronizedList` does not solve everything.** It protects each call, and not a sequence of them. Four threads doing "if it does not contain, add" with 500 distinct values ended up with 534 elements in the list. If several threads will use it, choose a concurrent collection and its atomic operations, such as `ConcurrentHashMap.newKeySet().add(x)`. See `concurrent-collections-and-compound-actions`.
- **Under-sizing a collection costs memory and copy time; over-sizing wastes memory for nothing** — the win from accurate sizing only exists if the estimate is actually close; a wildly-oversized initial capacity trades the resize cost for permanently wasted heap instead.
- **Laziness is a win for short-circuiting operations (`findFirst`, `anyMatch`, `limit`) and a non-issue for ones that must see everything anyway (`collect`, `count` without `limit`, `forEach`)** — don't expect a lazy pipeline to magically save work on an operation that was always going to process the entire stream regardless of how the intermediate steps are written.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 12 "Java SE API Tips", "Java Collections API" and "Stream and Filter Performance", pp. 392-401 — book
- [Collections — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Collections.html) — doc
- [Stream — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Stream.html) — doc
