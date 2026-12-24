---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A **singleton** is a class that should have a single object in the whole program. This is the way that almost everybody writes the first time:

```java
class Config {
    private static Config instance;

    static Config get() {
        if (instance == null) {          // several threads can enter here together
            instance = new Config();
        }
        return instance;
    }
}
```

I had 20 threads call `get()` at the same time, with a constructor that takes 2 ms:

| | Objects created |
|---|---|
| Expected | 1 |
| Happened | **20** |

This lesson shows two ways that do not fail, and when not to use any.

## Use Cases

- A configuration read once and used everywhere.
- Understanding old code full of `getInstance()`.
- A class with only `static` methods, that nobody should create.

## Deep Dive

I ran everything with Java 25.

### With `enum`: the simplest

```java
enum Config {
    INSTANCE;

    private final Map<String, String> values = new ConcurrentHashMap<>();

    String get(String key) { return values.get(key); }
}
```

Java guarantees a single object of each value of an `enum`, whatever the number of threads.

### With a class inside: created only when used

```java
class Config {
    private Config() {}

    private static class Holder {
        static final Config INSTANCE = new Config();
    }

    static Config get() { return Holder.INSTANCE; }
}
```

Java only loads `Holder` at the first call to `get()`, and does this once, even with several threads. In the test: 0 objects before the first call, and 1 after it, with 20 threads.

If the object is cheap, even simpler: `static final Config INSTANCE = new Config();`.

### Can someone create a second one?

I tried in two ways:

| Attack | Common class | `enum` |
|---|---|---|
| Reflection on the private constructor | **Created another** | `Cannot reflectively create enum objects` |
| Writing and reading with Java serialization | **Created another** | The same object |

In a common program, nobody does this to you. If the class is `Serializable`, use the `enum`.

### With Spring, you do not write one

A `@Service` or `@Component` already has a single object per application, and Spring creates and delivers it. The advantage is in the test: you pass a false one in the constructor. With `Config.get()` in the middle of the code, you cannot.

### A class that nobody should create

```java
final class Prices {
    private Prices() {}      // nobody creates one

    static int withTax(int cents) { return cents + cents * 23 / 100; }
}
```

Without the private constructor, Java creates a public one on its own, and `new Prices()` compiles.

## Trade-offs

- **A singleton is a global variable**: any part of the program changes it, and a test leaves dirt for the next. If it only holds data that never change, the problem is much smaller.
- **One per program is not one in the world**: with 3 copies of the application running, there are 3 objects. For something unique among all of them, use the database.
- **It is shared by all threads**: a common `HashMap` inside it will corrupt data. See [concurrent collections](concurrent-collections-and-compound-actions).

## Documentation Links

- [Enum — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Enum.html) — doc
- [Constructor.newInstance() — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/reflect/Constructor.html#newInstance(java.lang.Object...)) — doc
- [AccessibleObject.setAccessible() — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/reflect/AccessibleObject.html#setAccessible(boolean)) — doc
- [InaccessibleObjectException — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/reflect/InaccessibleObjectException.html) — doc
- [Serializable — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/io/Serializable.html) — doc
- [Java Object Serialization Specification](https://docs.oracle.com/en/java/javase/25/docs/specs/serialization/index.html) — doc
