---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Are 2.0 and 2.00 equal? In Java, it depends on whom you ask:

```java
var a = new BigDecimal("2.0");
var b = new BigDecimal("2.00");

a.equals(b);                          // false: the scale is different
a.compareTo(b);                       // 0: the same value

new HashSet<>(List.of(a, b)).size();  // 2
new TreeSet<>(List.of(a, b)).size();  // 1
```

`equals` asks "are they the **same**?". `compareTo` asks "which one comes **first**?", and 0 means "neither". Almost always the two agree. When they do not, a collection changes size according to its type.

This lesson shows who uses which, and the most common mistakes.

## Use Cases

- Comparing money without falling into the trap of the scale.
- Writing `compareTo` in your classes.
- Understanding why an item disappeared from a `TreeSet`.

## Deep Dive

I executed everything with Java 25.

### Who uses which

| Uses `equals` | Uses `compareTo` or `Comparator` |
|---|---|
| `HashMap`, `HashSet` (with `hashCode`) | `TreeMap`, `TreeSet` |
| `List.contains`, `indexOf`, `remove` | `sort`, `min`, `max` |
| `distinct()` | `sorted()`, `binarySearch` |

### What each one returns

| | `equals` | `compareTo` |
|---|---|---|
| Returns | `true` or `false` | negative, 0 or positive |
| With `null` | `false` | `NullPointerException` |
| Exists in | every object | only in whoever implements `Comparable` |

Do not test `compareTo(...) == 1`. The contract only promises the **sign**.

### Money

To know if two amounts are equal, use `a.compareTo(b) == 0`. For keys of a `HashMap`, make the scale uniform before, for example with `setScale(2)`.

### `double` has its own rules

```java
Double nan = Double.NaN;
nan == Double.NaN;                // false: as primitives, NaN is different from everything
nan.equals(Double.NaN);           // true

0.0 == -0.0;                      // true
Double.valueOf(0.0).equals(-0.0); // false
Double.compare(0.0, -0.0);        // 1
```

The objects needed different rules from `==`. Without them, a `NaN` would never be found in a `HashSet`, and sorting a list with `NaN` would not work.

### Never subtract to compare

```java
Comparator<Integer> wrong = (x, y) -> x - y;
wrong.compare(Integer.MAX_VALUE, -1);   // -2147483648: says that the maximum is smaller than -1

Comparator<Integer> right = Integer::compare;
```

The subtraction overflows, and the sign is inverted. With small numbers it works, and that is why it passes in the tests. Sorting lists of 200 random numbers like this, I received:

`IllegalArgumentException: Comparison method violates its general contract!`

And when there is no exception, the order simply comes out wrong.

### Make the two agree

If `compareTo` gives 0 only when `equals` gives `true`, the class is "consistent with equals", and any collection works in the same way. With records, `equals` is ready, and it is enough to compare all the fields:

```java
record Version(int major, int minor) implements Comparable<Version> {
    private static final Comparator<Version> ORDER =
            Comparator.comparingInt(Version::major).thenComparingInt(Version::minor);

    @Override public int compareTo(Version other) { return ORDER.compare(this, other); }
}
```

## Trade-offs

- **A `Comparator` for one screen does not need to agree**: sorting a list by price is fine. The problem is using it in a `TreeSet` or `TreeMap`, where [a tie erases data](tree-set).
- **`compareTo` in the class is only one**: use it for the natural order, and `Comparator` for the others.
- **If you write `equals`, write `hashCode`**: see [the contracts](equals-hashcode-and-tostring-contracts).
- **Text for people**: `String.compareTo` puts "Z" before "a", and "é" after "z". Use a `Collator`.

## Documentation Links

- [Comparable (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Comparable.html) (doc)
- [Object.equals (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Object.html#equals(java.lang.Object)) (doc)
- [BigDecimal (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/math/BigDecimal.html) (doc)
- [Question 402: equals vs compareTo (YouTube Short)](https://youtube.com/shorts/bsB3rAGONI8) (video)
