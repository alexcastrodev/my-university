---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

`int` is a number. `Integer` is an object that contains a number. The compiler converts between them by itself, and most of the time the difference disappears. It comes back in three ways: comparing with `==` compares *objects*, an `Integer` can be `null`, and each object costs memory. In *Effective Java*, Joshua Bloch dedicates an item to it: prefer primitive types to boxed primitives.

This concept shows where the conversion happens, why `127 == 127` is true and `128 == 128` is false, and how much boxing costs. All outputs are from JDK 25.

## Use Cases

- **Collections and generics**, which only accept objects: `List<Integer>`, `Map<Long, String>`.
- **A value that may be absent**, such as a nullable database column.
- **Finding a test that passes with small ids and fails with large ones.**
- **Reducing allocation** in a loop that processes many numbers.
- **The certification exam**, where the cache, unboxing of `null` and `remove(int)` are recurring questions.

## Deep Dive

### What the compiler writes for you

```java
Integer f() { return 1; }
int g(Integer x) { return x; }
```

The bytecode shows the two calls you did not write:

```
invokestatic   Integer.valueOf:(I)Ljava/lang/Integer;    // boxing
invokevirtual  Integer.intValue:()I                      // unboxing
```

Every rule below follows from that: boxing is `valueOf`, unboxing is a method call on a reference.

### The cache: 127 yes, 128 no

```java
Integer a = 127, b = 127;
Integer c = 128, d = 128;
a == b;          // true
c == d;          // false
c.equals(d);     // true
```

`==` between two references asks whether they are the same object. The language specification requires values from -128 to 127 to be boxed into the same object, and `valueOf` keeps those ready. Outside that range, each boxing may create another object.

| Type | Same object guaranteed |
|---|---|
| `Integer`, `Short`, `Long` | -128 to 127 |
| `Byte`, `Boolean` | all values |
| `Character` | `\u0000` to `\u007f` |
| `Float`, `Double` | none |

With `Character`, `'a' == 'a'` gave `true` and `'é' == 'é'` gave `false`.

The upper limit of `Integer` can be raised with `-XX:AutoBoxCacheMax=1000`, and then `128 == 128` becomes `true`. The same code can therefore give different results on two machines. **Compare wrappers with `equals`, or unbox them first.**

A curiosity that comes from the same cause: with `c` and `d` equal to 128, `c <= d && c >= d && c != d` is `true`. The operators `<=` and `>=` unbox, and `!=` between two references does not.

### When == unboxes

If one side is primitive, the other is unboxed and the comparison is numeric:

| Expression | Result |
|---|---|
| `c == 128`, with `c` an `Integer` | `true` |
| `l == 127`, with `l` a `Long` | `true` |
| `l.equals(127)`, with `l` a `Long` | **`false`** |
| `Integer == Long` | does not compile |

The third one catches people often. `127` is boxed to `Integer`, and `Long.equals` requires another `Long`. The same thing hides in a map:

```java
Map<Long, String> map = Map.of(1L, "one");
map.get(1);      // null, looks for an Integer
map.get(1L);     // "one"
```

It compiles because `get` receives `Object`.

### Unboxing null

```java
Map<String, Integer> count = new HashMap<>();
int n = count.get("k");
```

```
NullPointerException: Cannot invoke "java.lang.Integer.intValue()"
because the return value of "java.util.Map.get(Object)" is null
```

Use `getOrDefault("k", 0)`, or `merge("k", 1, Integer::sum)` to count.

The conditional operator hides the same problem. If one side is `Integer` and the other is `int`, the type of the whole expression is `int`:

```java
Integer r = found ? lookup() : 0;     // lookup() returns null: NullPointerException
```

It also mixes numeric types. `Object o = true ? 1 : 2.0;` stores `1.0`, because the `int` is promoted to `double`.

### remove(int) and remove(Object)

```java
List<Integer> list = new ArrayList<>(List.of(10, 20, 1));
list.remove(1);                     // by index: [10, 1]
list.remove(Integer.valueOf(1));    // by value: [10]
```

Overload resolution tries first without boxing, so `remove(1)` is the index version.

### The cost

```java
Long sum = 0L;                                  // the mistake is the capital L
for (int k = 0; k < 100_000_000; k++) sum += k;
```

| Accumulator | Time (4 runs) | Allocated |
|---|---|---|
| `Long` | 130 to 275 ms | 2,400 MB |
| `long` | 23 to 28 ms | none |

It is 24 bytes for each addition, all thrown away. For one million numbers stored, `int[]` took 4 MB and `ArrayList<Integer>` took 20 MB: a 4-byte reference plus a 16-byte object for each one.

For streams, `IntStream`, `LongStream` and `DoubleStream` avoid boxing, and so do interfaces such as `ToIntFunction` and `IntPredicate`.

### Constructors and synchronized

`new Integer(5)` always creates another object and has been deprecated since Java 9. Use `Integer.valueOf(5)`, or just `5`.

Do not use a wrapper as a lock. As the cache is shared by the whole JVM, two unrelated classes could dispute the same `Integer`. The compiler warns:

```
warning: [identity] attempt to synchronize on an instance of a value-based class
```

The wrappers are value-based classes, and Project Valhalla intends to turn them into value classes, with no identity (see `project-valhalla`).

## Trade-offs

- **Primitive by default, wrapper when you need an object.** Local variables, counters and required fields are primitives. Generics and "may be absent" are the reasons for a wrapper.
- **`null` as a value is ambiguous.** In a field, `Integer` can mean "not informed", which `int` cannot say. In a method return, `OptionalInt` makes it explicit:
  ```java
  OptionalInt findAge(String name) { ... }   // the caller has to decide
  ```
- **Small numbers hide the bug.** A test with id 1 passes with `==`, and production with id 5,000 fails. Test with values above 127, and enable the rule in your static analyzer.
- **Boxing cost matters in volume.** In a loop of a hundred elements it does not show, and the JIT removes part of it. Measure before trading `List<Integer>` for `int[]`, because you lose the `List` API.

## Documentation Links

- [Java Language Specification 25, chapter 5: boxing and unboxing conversion](https://docs.oracle.com/javase/specs/jls/se25/html/jls-5.html) - doc
- [Integer (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Integer.html) - doc
- [JEP 390: Warnings for Value-Based Classes](https://openjdk.org/jeps/390) - doc
- Joshua Bloch, *Effective Java*, 3rd edition: "Prefer primitive types to boxed primitives" - book
