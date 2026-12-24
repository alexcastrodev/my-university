---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

This lesson has two parts: **collectors**, which join the result of a [stream](stream-api-fundamentals), and **parallel streams**, which divide the work among the cores.

The two meet in a common mistake. I put 100,000 numbers in a list, in parallel, using `forEach` and `add`. In 20 tries:

| Result | Times |
|---|---|
| Right | 5 |
| Numbers missing (one had only 43,907) | **10** |
| Exception | **5** |

With a collector, it is always right.

## Use Cases

- Total per city, orders per customer, average per month.
- Turning a list into a `Map`.
- Using all the cores in a long calculation.

## Deep Dive

I ran everything with Java 25, on 4 cores. The examples use `import static java.util.stream.Collectors.*` and these orders:

```java
record Order(String city, String customer, int cents, boolean paid) {}

var orders = List.of(
        new Order("Lisboa", "Ana", 5000, true),
        new Order("Porto", "Bia", 3000, true),
        new Order("Lisboa", "Caio", 2000, false),
        new Order("Braga", "Ana", 1000, true));
```

### Grouping

```java
orders.stream().collect(groupingBy(Order::city, summingInt(Order::cents)));
// {Lisboa=7000, Porto=3000, Braga=1000}

orders.stream().collect(groupingBy(Order::city, mapping(Order::customer, toList())));
// {Lisboa=[Ana, Caio], Porto=[Bia], Braga=[Ana]}
```

The first argument says **by what** to group. The second, **what to do** with each group. The order of the keys is not guaranteed. If you need it, use `groupingBy(Order::city, TreeMap::new, ...)`.

### Two groups: yes or no

```java
orders.stream().collect(partitioningBy(Order::paid, counting()));
// {false=1, true=3}
```

With `partitioningBy`, both keys always exist, even when one of the groups is empty. With `groupingBy`, a group without elements does not appear, and `get` returns `null`.

### `toMap` does not accept repeated keys

```java
orders.stream().collect(toMap(Order::city, Order::cents));
// IllegalStateException: Duplicate key Lisboa (attempted merging values 5000 and 2000)

orders.stream().collect(toMap(Order::city, Order::cents, Integer::sum));
// {Lisboa=7000, Porto=3000, Braga=1000}
```

It is good that it complains: without this, one of the orders would disappear. Say what to do with the two values in the third argument.

### Several numbers in one pass

```java
orders.stream().mapToInt(Order::cents).summaryStatistics();
// {count=4, sum=11000, min=1000, average=2750.000000, max=5000}
```

### Parallel: when it is worth it

`.parallel()` divides the data into pieces, one for each core, and joins the results. Dividing and joining also cost:

| Work | Normal | Parallel |
|---|---|---|
| Finding primes up to 3 million | 228 ms | **60 ms** |
| Adding 1,000 numbers | **0.003 ms** | 0.027 ms |
| Adding a `LinkedList` of 5 million | 15.7 ms | 14.6 ms |

- With a lot of calculation, 4 cores gave almost 4 times.
- With little work, it was **8 times slower**.
- A `LinkedList` is hard to divide: to find the middle, it is necessary to walk to it. Prefer `ArrayList` and arrays.

### Never change something outside

It is the mistake at the beginning:

```java
var result = new ArrayList<Integer>();
IntStream.range(0, 100_000).parallel()
        .forEach(result::add);               // wrong

List<Integer> right = IntStream.range(0, 100_000).parallel()
        .boxed()
        .toList();
```

Several threads change the same `ArrayList`, which was not made for this. Each step should only use what it receives and return something.

### `reduce` needs a neutral value

```java
IntStream.rangeClosed(1, 8).reduce(10, Integer::sum);              // 46
IntStream.rangeClosed(1, 8).parallel().reduce(10, Integer::sum);   // 116
```

The 10 was added once for each piece. The first value must change nothing: 0 to add, 1 to multiply. The operation must also give the same result in any grouping: subtraction does not.

### Do not use it to wait

All the parallel streams of the program share the same threads, about one per core. 40 tasks that only wait 50 ms:

| | Time |
|---|---|
| Parallel stream | 512 ms |
| [Virtual threads](thread-model-legacy-vs-virtual-threads) | **51 ms** |

And while it waits, the other parallel streams wait too.

## Trade-offs

- **On a server, think twice**: the cores are already busy with other requests. Parallel makes one faster and the others slower.
- **Collector or SQL**: if the data is in the database, `GROUP BY` there avoids bringing everything to the memory.
- **`forEach` in parallel has no order**: `forEachOrdered` keeps it, but loses part of the gain.
- **Three `groupingBy` one inside the other**: it works, but nobody reads it. Create a `record` for the key.

## Documentation Links

- [Collectors — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collectors.html) — doc
- [Collector — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collector.html) — doc
- [Stream — Java SE 25 API (see the "Parallelism" section)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Stream.html) — doc
- [Collector.Characteristics — what are the characteristics of a Collector?](https://youtube.com/shorts/zsSblXfes88) — video
- [java.util.stream package summary — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/package-summary.html) — doc
