---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

`final` promises that a field is assigned once. For years, that promise had an exception: with **deep reflection** (`setAccessible(true)` followed by `set`), any code could change a `final` field of an ordinary object. Java 26 started closing that door (JEP 500): it still works, but with a warning, and a future version will refuse it.

It matters for three reasons. For reading, because `final` should be believed. For performance, because the JVM cannot treat as a constant what can change. And for concurrency: the revised Java memory model (Manson, Pugh and Adve, 2005) gives special guarantees to `final` fields seen by other threads, which only hold if the field is not changed after construction.

The outputs come from Java 25 and 27.

## Use Cases

- **Preparing an application for Java 26 or later**, finding out which libraries change `final` fields.
- **Understanding the new warning** in the log.
- **Choosing how to deserialize** immutable objects.
- **Understanding why a changed field keeps showing the old value.**

## Deep Dive

### What was possible

```java
static class User {
    final String role;
    User(String role) { this.role = role; }
}

Field field = User.class.getDeclaredField("role");
field.setAccessible(true);
field.set(user, "admin");
```

| | Java 25 | Java 27 |
|---|---|---|
| `final` field of an ordinary class | changed, in silence | changed, **with a warning** |
| `final` field of a `record` | `IllegalAccessException` | `IllegalAccessException` |
| `static final` field | `IllegalAccessException` | `IllegalAccessException` |

Records and `static final` fields were already protected. The first line is the one that is changing:

```
WARNING: Final field role in class F$User has been mutated reflectively by class F in unnamed module
WARNING: Use --enable-final-field-mutation=ALL-UNNAMED to avoid a warning
WARNING: Mutating final fields will be blocked in a future release unless final field mutation is enabled
```

### The value that is two values

```java
static class User { final int max = 10; int max() { return max; } }
```

After changing `max` to 99 by reflection:

```
through the code       10
through reflection     99
```

`final int max = 10` is a compile-time constant. The compiler wrote the `10` directly inside the method, and the field is not even read. Code that depends on changing `final` fields was already unreliable.

### Testing the future today

The behavior that will come can be turned on now:

```bash
java --illegal-final-field-mutation=deny -jar app.jar
```

```
IllegalAccessException: class F cannot set final field F$User.role, unnamed module is not allowed to mutate final fields
```

The accepted values are `allow`, `warn` (the default in 26 and 27), `debug` and `deny`. With `warn` there is at most one warning per module, so the log does not show every case. `debug` shows all of them, with the stack trace. Run your test suite with `deny` on Java 26 or later: what fails is your list of work.

To find out in an application that is running, without interrupting it, use Flight Recorder:

```bash
java -XX:StartFlightRecording:filename=app.jfr -jar app.jar
jfr print --events jdk.FinalFieldMutation app.jfr
```

```
jdk.FinalFieldMutation {
  declaringClass = F$User
  fieldName = "role"
  stackTrace = [ F.set(Object, Class, String, Object) line: 3 ...
```

### Who does this: libraries

It is rarely your code. Gson 2.13 fills objects by reflection. With `final` fields, on Java 27:

| Target | `warn` | `deny` |
|---|---|---|
| ordinary class with `final` fields | works, with a warning | **fails** |
| `record` | works | works |

The record works because it is created through the constructor, with all the values, and nobody changes anything afterwards. Jackson 3 with a record also passed under `deny`. The solution for your data classes is the same: **pass the values through the constructor**, with a record or an annotated constructor (`@JsonCreator`).

### When a library still needs it

Allow only what is necessary while waiting for a new version:

```bash
java --enable-final-field-mutation=ALL-UNNAMED -jar app.jar
```

`ALL-UNNAMED` allows the entire classpath. With modules, you can name only one. In an executable jar, there is the manifest attribute `Enable-Final-Field-Mutation`.

## Trade-offs

- **Allowing hides the problem.** The option silences the warning and leaves the dependency on a behavior that will end. Write down why and until when.
- **Removing `final` to please a library** exchanges a guarantee for convenience. Prefer a record at the edge of the application, converted into the domain object.
- **Serialization continues to work.** Java's own mechanism has a dedicated path to rebuild objects, and it was left out of this restriction. That does not make it a good choice: see `serialization-risks-and-safer-alternatives`.
- **`final` is not immutability.** A `final List` can still receive elements. `final` protects the reference, and not the content. See `immutability-and-defensive-copying`.

## Documentation Links

- [The Java Memory Model (Manson, Pugh and Adve, POPL 2005)](http://rsim.cs.uiuc.edu/Pubs/popl05.pdf) - paper
- [JEP 500: Prepare to Make Final Mean Final](https://openjdk.org/jeps/500) - doc
- [Java Language Specification, Chapter 17: Threads and Locks (17.5, final Field Semantics)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-17.html) - doc
