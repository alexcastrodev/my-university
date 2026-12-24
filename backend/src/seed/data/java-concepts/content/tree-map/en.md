---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Up to 12,000, no tax. From 12,000, 10%. From 30,000, 20%. From 80,000, 30%. In which range does an income of 45,000 fall?

Many people write a chain of `if`. With a `TreeMap`, it is one line:

```java
var rates = new TreeMap<Integer, String>(Map.of(
        0, "0%", 12_000, "10%", 30_000, "20%", 80_000, "30%"));

rates.floorEntry(45_000);   // 30000=20%
rates.floorEntry(30_000);   // 30000=20%: the exact value counts
rates.floorEntry(-1);       // null: below the first range
```

`floorEntry` gives the largest key that does **not go over** the value. A new range is a new entry, and not a new `if`.

This lesson shows this and other questions that only a map in order answers.

## Use Cases

- Ranges: tax, freight by weight, discount by quantity.
- "What was the price on this day?", when there are only the dates of the changes.
- Reports in order of key.

## Deep Dive

I measured with Java 25.

### The four neighbors

| Method | For 30,000 in the example | |
|---|---|---|
| `floorEntry` | 30,000 | equal or smaller |
| `lowerEntry` | 12,000 | strictly smaller |
| `ceilingEntry` | 30,000 | equal or larger |
| `higherEntry` | 80,000 | strictly larger |

When there is none, the answer is `null`. Handle this case: a negative income, in the example, has no range.

### The value at a certain date

```java
var prices = new TreeMap<LocalDate, BigDecimal>();
prices.put(LocalDate.of(2026, 1, 10), new BigDecimal("9.90"));
prices.put(LocalDate.of(2026, 6, 1), new BigDecimal("12.50"));

var may = prices.floorEntry(LocalDate.of(2026, 5, 20));   // the price of January 10
var firstHalf = prices.headMap(LocalDate.of(2026, 7, 1)); // a window, not a copy
```

There is no price registered on May 20. The one in force is the last one before it.

`headMap`, `tailMap` and `subMap` are **windows**: what changes in the map appears in them, and removing from them removes from the map.

### How much the order costs

With 1 million random keys:

| | `HashMap` | `TreeMap` |
|---|---|---|
| Insert all | 81 ms | 782 ms |
| Search for all | 48 ms | 640 ms |
| Find the nearest key, 1,000 times | about 12 s | **0.35 ms** |

For searching by exact key, use [`HashMap`](hash-map). For the nearest one, there is no comparison.

### The comparison decides who is equal

The `TreeMap` does not use `equals` nor `hashCode`. If the comparison gives 0, it is the same key, and `put` **replaces the value**.

With `new TreeMap<>(String.CASE_INSENSITIVE_ORDER)`, "Ana" and "ana" are the same key. It is useful for HTTP headers. But if it was not on purpose, you lose data. See the same trap in the [`TreeSet`](tree-set).

## Trade-offs

- **`null` as a key**: gives `NullPointerException` in the natural order.
- **If the map is built once and only read**, a sorted array with [binary search](/algorithms/algorithms-concepts/binary-search) does the same and takes less memory.
- **To keep the order of insertion**, it is not this one: it is the [`LinkedHashMap`](linked-hash-map).
- **Several threads**: use `ConcurrentSkipListMap`.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, pp. 614–615 — book
- [TreeMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/TreeMap.html) — doc
- [NavigableMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/NavigableMap.html) — doc
