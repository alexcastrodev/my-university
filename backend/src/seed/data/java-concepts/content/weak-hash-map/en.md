---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You want to attach a piece of information to an object that is not yours. With a `HashMap`, there is a problem: the map holds the object, and it never leaves the memory, even when nobody else uses it.

`WeakHashMap` holds the key **weakly**. When only the map knows the key, the garbage collector can take it, and the entry disappears:

```java
var notes = new WeakHashMap<User, String>();
var ana = new User("Ana");
notes.put(ana, "likes coffee");
notes.put(new User("Bruno"), "likes tea");   // nobody else keeps Bruno

// after the garbage collector runs, only Ana remains
```

I tested with 3 entries in Java 25: two keys without any other owner. After the garbage collector, there was 1 left.

This lesson shows two ways in which this goes wrong, and what to use for a cache.

## Use Cases

- Extra data about objects created by a library.
- Information per class or per `ClassLoader`, without preventing them from being unloaded.

## Deep Dive

### Mistake 1: the value holds the key

```java
class Photo {
    final User owner;                  // points to the key
    Photo(User owner) { this.owner = owner; }
}
var photos = new WeakHashMap<User, Photo>();     // nothing ever leaves
```

The map holds the value **strongly**. The value holds the key. So there is always somebody who uses the key, and the entry never leaves. I put in 50 entries like this one, without any other owner: **all 50 stayed**.

The solution is to make the value weak too:

```java
var photos = new WeakHashMap<User, WeakReference<Photo>>();
```

With this, none stayed. But notice: now the value can also disappear at any moment. This serves only if you know how to do without it.

### Mistake 2: keys that never disappear

I put in 5 entries, with keys that I did not save in any variable. These are the ones that stayed:

| Key | Stayed? |
|---|---|
| `"literal"` | **yes** |
| `new String("copy")` | no |
| `String.valueOf(1000)` | no |
| the number `100` | **yes** |
| the number `100_000` | no |

Texts written in the code and small numbers are kept by Java itself, for sharing. With them, the entry never leaves. With the others, it disappears almost immediately. For text and numbers, it never makes sense.

Use as a key an object with its own identity, whose life you want to follow.

### When does it disappear?

Nobody knows. It depends on when the garbage collector runs. The entry is removed at the next operation on the map, such as `get` or `size`.

That is why `size()` can decrease by itself, and `containsKey` followed by `get` can give `null`. Always do a single `get`, and check the `null`.

### It is not a cache

A good cache keeps what is **used a lot**. This one keeps what **somebody holds**. They are different things: it can throw out the most used item, and does not have a maximum size.

For a cache, use Caffeine, with a maximum size and an expiry time. See [weak, soft and phantom references](weak-soft-and-phantom-references) for the other types.

## Trade-offs

- **It uses `equals`, and not identity**: two equal keys are the same entry. When the first key disappears, the entry goes with it, although the second still exists.
- **It is not for several threads**: use `Collections.synchronizedMap(new WeakHashMap<>())`.
- **If you control the class**, a field in it is simpler than any map.
- **For information per thread or per request**, look at `ScopedValue`.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, p. 612 — book
- [WeakHashMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/WeakHashMap.html) — doc
- [WeakReference — java.lang.ref](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ref/WeakReference.html) — doc
- [Map — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Map.html) — doc
