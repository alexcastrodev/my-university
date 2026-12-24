---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

A **stream** is a way of saying what you want from a list of data, step by step, without writing the loop. This one looks for the first multiple of 7, among 1 million numbers, and squares it:

```java
int firstSquare = IntStream.rangeClosed(1, 1_000_000)
        .filter(n -> n % 7 == 0)
        .map(n -> n * n)
        .findFirst()
        .getAsInt();      // 49
```

I counted how many times each step ran:

| Step | Expected by many | Really |
|---|---|---|
| `filter` | 1,000,000 | **7** |
| `map` | 142,857 | **1** |

The stream does only what is necessary. This lesson shows how it works, and the mistakes that come from not knowing it.

## Use Cases

- Filtering, transforming and joining data from a list.
- Looking for the first one that serves.
- Adding, counting, finding the largest.

## Deep Dive

I ran everything with Java 25.

### The three parts

```java
List<String> names = orders.stream()        // 1. where the data comes from
        .filter(Order::paid)                // 2. steps
        .map(Order::customer)
        .distinct()
        .sorted()
        .toList();                          // 3. the result
```

It reads like a sentence: "of the orders, take the paid ones, get the customer, without repeating, in order, as a list".

### One element at a time

It seems that `filter` goes through everything, and then `map` goes through everything. It is not so:

```java
Stream.of("Ana", "Bia", "Caio")
        .filter(n -> n.length() == 3)
        .map(String::toUpperCase)
        .forEach(System.out::println);
```

The order in which it happened:

| Element | Steps |
|---|---|
| Ana | `filter`, `map`, `forEach` |
| Bia | `filter`, `map`, `forEach` |
| Caio | `filter`: stops here |

That is why `findFirst` can stop early:

```viz
type: moves
mark 0 | Not a multiple of 7: discarded.
mark 1 | Not a multiple of 7: discarded.
mark 2 | Not a multiple of 7: discarded.
mark 3 | Not a multiple of 7: discarded.
mark 4 | Not a multiple of 7: discarded.
mark 5 | Not a multiple of 7: discarded.
mark 6 | 7 passes. It becomes 49, and everything stops here.
---
1
2
3
4
5
6
7
8
9
```

### Some steps need everything

`sorted` cannot give the first one without seeing the last. With 1,000 numbers, `sorted().limit(3)` read all 1,000. So put the `filter` **before** the `sorted`: there will be less to sort.

### Without a final step, nothing runs

```java
orders.stream().filter(o -> { log(o); return true; });   // does nothing
```

`filter` and `map` only prepare. What makes it run is the last step: `toList`, `forEach`, `count`, `sum`, `findFirst`.

Even with a final step, Java can skip some. I put a `peek` that counts in a list of 3, and ended with `count()`. The answer was 3, and the `peek` ran **zero** times: Java already knew the size. Never put something important in a `peek`.

### It only serves once

```java
var stream = Stream.of(1, 2);
stream.count();
stream.count();   // IllegalStateException
```

The message is `stream has already been operated upon or closed`. Keep the list, and call `stream()` again.

### Numbers: use `mapToInt`

```java
int total = orders.stream()
        .mapToInt(Order::cents)
        .sum();
```

Besides having `sum`, `average` and `max`, it avoids creating an object for each number. Adding 5 million numbers from a `List<Integer>`:

| | Time |
|---|---|
| `reduce(0, Integer::sum)` | 24.3 ms |
| `mapToInt(x -> x).sum()` | **2.9 ms** |

## Trade-offs

- **Stream or `for`**: both are good. Use a `for` when you need to change variables outside, leave in the middle, or handle a checked exception.
- **`toList()` cannot be changed**: `add` throws `UnsupportedOperationException`. If you need to change it, use `collect(Collectors.toCollection(ArrayList::new))`.
- **Ten steps in a row are hard to read**: give a name to a part of them, in a method.
- **To group, join and use several cores**: see [collectors and parallel streams](stream-collectors-and-parallel-streams). To create your own steps, see [gatherers](stream-gatherers-in-practice).

## Lab

In this lab you get `SalesReport`, with the report methods left empty, and the `Sale` record ready. Your job is to implement each report as a stream pipeline. The core idea is to gain comfort with filter/map/reduce/collect, so that summarizing a collection stops being a `for` loop with accumulator variables and becomes a declarative description of the result you want.

**The scenario**

Questions about a list of sales.

- `Sale(product, amount)`: a product and an amount.
- `totalAmount(sales)`: the sum of all amounts.
- `productNamesSorted(sales)`: distinct product names, in alphabetical order.
- `topSaleByAmount(sales)`: the sale with the highest amount.
- `totalsByProduct(sales)`: the total per product, in a `Map<String, Double>`.
- `averageAmount(sales)`: the average amount (optional).

Every method receives a `List<Sale>` and must be written as a pipeline, not a loop.

**What you will do, step by step**

1. **Sum (TODO-00).** Use `mapToDouble` followed by `sum()`. On an empty list the total is zero, and a test covers that.
2. **Distinct, sorted names (TODO-01).** Extract each sale's product with `map`, drop repeats with `distinct()`, order with `sorted()` and collect into a list.
3. **Top sale (TODO-02).** Use `max` with `Comparator.comparingDouble(Sale::amount)`. `max` returns an `Optional`: turn the empty case into `NoSuchElementException("no sales")`.
4. **Group and sum (TODO-03).** Use `Collectors.groupingBy` with `Collectors.summingDouble` to get the total per product.

**How you know you are done**

`mvn test` is all green. You should be able to point out, in each method, which step is intermediate (`map`, `distinct`, `sorted`) and which is terminal, and explain why nothing runs until the terminal operation is called.

**Optional challenges**

- **TODO-04:** implement `averageAmount()`, returning the average amount, or `0.0` if the list is empty. Compare how you express "no sales" here (an empty result) with what `topSaleByAmount()` does for the same input (an exception).

**Prerequisites:** basic Java syntax, lambdas and method references. The project uses Java 21 and Maven.

**How to run it:** clone the repository, go into `java-concepts/stream-api-fundamentals` and run `mvn test` (from the root: `mvn -pl java-concepts/stream-api-fundamentals test`). The methods start out throwing `UnsupportedOperationException("Not implemented yet.")` and the `TODO-NN` comments carry hints, so the red tests are your checklist.

## Documentation Links

- [java.util.stream — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/package-summary.html) — doc
- [Stream — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Stream.html) — doc
- [Collector — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collector.html) — doc
- [Collectors — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collectors.html) — doc
- [Gatherer — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Gatherer.html) — doc
- [Gatherers — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Gatherers.html) — doc
- [JEP 485: Stream Gatherers](https://openjdk.org/jeps/485) — doc
