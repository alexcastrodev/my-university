---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Understand the `Collection` interface: the generic root upon which the Collections Framework is built. Any class that defines a collection must implement it (directly or through a subinterface like `List` or `Set`), and because `Collection` extends `Iterable`, every collection can be cycled through with a for-each loop.

## Use Cases

- Writing a method that accepts any kind of group of objects — `ArrayList`, `HashSet`, `ArrayDeque`, ... — by declaring the parameter as `Collection<E>` instead of a specific implementation.
- Adding or removing elements one at a time (`add`, `remove`) or against another collection in bulk (`addAll`, `removeAll`, `retainAll`).
- Checking membership or overlap between two collections without iterating manually (`contains`, `containsAll`).
- Converting a collection to an array to interoperate with array-based APIs (`toArray`).
- Processing elements as a `Stream` (`stream`, `parallelStream`) instead of writing an explicit loop.
- Recognizing, before calling a mutator, that a collection produced by a factory like `List.of()` is unmodifiable.

## Deep Dive

### Collection extends Iterable

```java
interface Collection<E>
```

`E` is the type of the objects that the collection holds. `Collection` extends `Iterable`, so every collection must supply an `iterator()`, and works in a for-each loop. The for-each does not need a `Collection`: any `Iterable` will do, and so will an array.

```mermaid
classDiagram
    class Iterable { <<interface>> }
    class Collection { <<interface>> }
    class List { <<interface>> }
    class Set { <<interface>> }
    class Queue { <<interface>> }
    Iterable <|-- Collection
    Collection <|-- List
    Collection <|-- Set
    Collection <|-- Queue
```

### Adding elements: add and addAll

```java
Collection<String> names = new ArrayList<>();
names.add("Ann");                                  // boolean add(E obj)

Collection<String> more = new ArrayList<>(List.of("Bob", "Cid"));
names.addAll(more);                                // boolean addAll(Collection<? extends E> c)
```

`add()` returns `false` if the collection doesn't allow duplicates and the object is already a member (e.g., a `Set`); otherwise it returns `true`. `addAll()` adds every element of `c` to the invoking collection and returns `true` if the invoking collection changed as a result.

### Removing elements: remove, removeAll, retainAll, removeIf, clear

```java
names.remove("Ann");                       // remove one specific object
names.removeAll(List.of("Bob"));           // remove every element also in c
names.retainAll(List.of("Cid"));           // keep only elements also in c
names.removeIf(n -> n.length() > 3);       // default method; remove those matching a Predicate
names.clear();                              // empty the collection completely
```

`removeAll()` computes a set *difference* (invoking collection minus `c`); `retainAll()` computes an *intersection* (only what's shared with `c`). Both return `true` if the invoking collection changed.

**Pay attention to what you pass to them.** For each element, `removeAll` and `retainAll` may call `contains` on the argument, and in a `List` that means going through everything. I removed from a `HashSet` a list of the same size, with no element in common:

| | 20,000 | 40,000 |
|---|---|---|
| `set.removeAll(list)` | 134 ms | 515 ms |
| `set.removeAll(new HashSet<>(list))` | 1 ms | less than 1 ms |

Doubling the size made it four times slower. When the argument is a big list, convert it to a `HashSet` first. The same is true for `ArrayList.removeAll`.

### Querying: contains, containsAll, isEmpty, size, equals

```java
names.contains("Cid");                     // true if Cid is a member
names.containsAll(List.of("Cid", "Ann"));  // true if all of these are members
names.isEmpty();
names.size();
```

Two collections can be compared for equality with `equals()`, but the precise meaning of "equal" depends on the implementing subinterface — `List` cares about element order, `Set` doesn't.

### Iterating and streaming

```java
Iterator<String> it = names.iterator();          // manual traversal
Stream<String> s = names.stream();               // default method
Stream<String> ps = names.parallelStream();      // default method, may run in parallel
Spliterator<String> sp = names.spliterator();    // default method
```

`stream()` returns a stream that uses the invoking collection as its source; `parallelStream()` returns one that, if possible, splits its source across parallel operations.

### Converting to an array: toArray()

`toArray()` has three forms:

```java
Object[] a1 = names.toArray();                     // Object[] toArray()
String[] a2 = names.toArray(new String[0]);         // <T> T[] toArray(T[] array)
String[] a3 = names.toArray(String[]::new);         // default <T> T[] toArray(IntFunction<T[]> gen), JDK 11+
```

The first form always returns `Object[]`. The second returns an array typed to match the array passed in — but that type parameter `T` is independent of `E`, so the compiler accepts an array of the *wrong* element type, and the mismatch only surfaces at runtime:

```java
Collection<String> names = List.of("Ann", "Bob");
Integer[] wrongType = names.toArray(new Integer[0]); // compiles; ArrayStoreException at runtime
```

### Unmodifiable collections

Factory methods like `List.of()` return a fixed collection whose contents cannot be changed. Calling any mutator on one throws `UnsupportedOperationException` rather than silently doing nothing:

```java
Collection<String> fixed = List.of("Ann", "Bob");
fixed.add("Cid"); // UnsupportedOperationException
```

## Trade-offs

- **`removeAll` vs. `retainAll` read almost identically but do opposite things** — `removeAll(c)` keeps only elements *not* found in `c` (difference), while `retainAll(c)` keeps only elements *also* found in `c` (intersection). Reaching for the wrong one by habit swaps the result to its complement instead of raising an error.
- **Optional methods fail at runtime, not compile time** — `add`, `remove`, and the other mutators are declared by `Collection`, but an implementation is free to reject them. Calling one on an unmodifiable collection compiles fine and throws only when executed:

  ```java
  Collection<String> fixed = List.of("a", "b");
  fixed.add("c"); // UnsupportedOperationException
  ```
- **Object-typed queries trade static safety for ClassCastException** — `contains`, `remove`, and similar methods accept `Object`, not `E`, so passing a value of an incompatible type compiles without complaint and only fails when the collection actually tries to compare it:

  ```java
  Collection<String> set = new TreeSet<>(List.of("a", "b"));
  set.contains(42); // ClassCastException: Integer cannot be compared to String
  ```
- **`toArray(T[])` compiles for any component type, correct or not** — because its type parameter isn't tied to the collection's element type `E`, an array of an incompatible type is accepted at compile time and only fails when elements are actually copied into it:

  ```java
  Collection<String> names = List.of("Ann", "Bob");
  Integer[] wrongType = names.toArray(new Integer[0]); // ArrayStoreException
  ```

## Lab

In this lab you get the `CollectionOps` utility class with four empty static methods. Your job is to implement them using the bulk operations of the `Collection` interface. The core idea is to understand the difference between `retainAll` (intersection) and `removeAll` (difference), two operations that are easy to swap by mistake, and to do it without mutating the collections you receive.

**The scenario**

Set-like operations over collections of `String`.

- `intersection(a, b)`: elements present in both collections.
- `difference(a, b)`: elements of `a` that are not in `b`.
- `removeBlank(source)`: the collection without empty or whitespace-only strings.
- `toStringArray(source)`: the collection converted into a real `String[]`.

The tests check that `a`, `b` and `source` keep the same size after the calls, so copying before changing is part of the exercise.

**What you will do, step by step**

1. **Intersection (TODO-00).** Copy `a` into a new mutable collection and call `retainAll(b)` on it. Return the copy, never change `a` or `b`.
2. **Difference (TODO-01).** Same structure: copy `a` and call `removeAll(b)`. Compare with the previous step and notice how swapping one method inverts the result.
3. **Remove blanks (TODO-02).** Copy `source` and use `removeIf` with a `Predicate` that identifies blank strings (`isBlank()`).
4. **Convert to an array (TODO-03).** Use the `toArray` overload that takes a generator (`IntFunction<T[]>`, for example `String[]::new`). A test checks that the result is a `String[]` and not an `Object[]`.

**How you know you are done**

`mvn test` is all green. You should be able to say which operation keeps and which removes the common elements, and why the no-argument `toArray()` would not work here.

**Optional challenges**

- **BONUS-00:** add `overlaps(Collection<String> a, Collection<String> b)`, which returns `true` if the collections share at least one element, without building a full intersection.

**Prerequisites:** basic Java syntax and `ArrayList`. The project uses Java 21 and Maven.

**How to run it:** clone the repository, go into `java-concepts/collection-interface` and run `mvn test` (from the root: `mvn -pl java-concepts/collection-interface test`). The methods start out throwing `UnsupportedOperationException("Not implemented yet.")` and the `TODO-NN` comments carry hints, so the red tests are your checklist.

## Documentation Links

- [Collection — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Collection.html) — doc
- [List — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/List.html) — doc
- [Collections Framework Overview — The Java Tutorials](https://docs.oracle.com/javase/tutorial/collections/index.html) — doc
