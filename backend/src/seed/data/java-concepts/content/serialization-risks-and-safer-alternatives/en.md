---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`implements Serializable` looks like a one-line decision, but it is a permanent one: the default serialized form exposes a class's private field layout as part of its API forever, and — the sharper problem — deserialization manufactures objects directly from a byte stream without ever running the class's constructor. Any invariant the constructor was supposed to enforce has to be re-enforced by hand, against input that is fully attacker-controlled. This is not a historical footnote; insecure deserialization of untrusted data remains a live vulnerability class today (it's still in OWASP's risk categories), and the JDK ships a dedicated filtering mechanism, `ObjectInputFilter`, specifically to contain it.

## Use Cases

- Deciding whether a new class should implement `Serializable` at all — value classes and simple data carriers are reasonable candidates; classes representing active resources (thread pools, connections) rarely should.
- Hardening any class that already implements `Serializable` and has invariants (a non-null field, a range check, an ordering constraint) that a hand-crafted byte stream could otherwise violate.
- Choosing between hand-written defensive `readObject` logic and the serialization proxy pattern when a class must remain both serializable and safe against malicious input.
- Configuring `ObjectInputFilter` on any `ObjectInputStream` that will ever deserialize data from outside the current process — network input, uploaded files, another service's payloads.

## Deep Dive

### Why `Serializable` is a bigger commitment than it looks

Two costs compound. First, the default serialized form mirrors a class's private fields, so those fields become part of its exported API — changing the internal representation later can silently break compatibility with previously serialized instances. Second, and more dangerous: `ObjectInputStream.readObject()` builds an object straight from bytes and never calls the class's constructor. Any validation the constructor performs is simply skipped.

```java
public final class Range implements Serializable {
    private final int value;

    public Range(int value) {
        if (value <= 0) {
            throw new IllegalArgumentException("value must be positive");
        }
        this.value = value;
    }

    public int value() { return value; }
}
```

`new Range(0)` cannot exist: the constructor forbids it. But reading an object from bytes never goes through `new Range(...)`. Serialize a valid `Range`, change one byte, and read it back: you get a `Range` with an invalid `value`, and no exception:

```java
byte[] bytes = serialize(new Range(1));      // a normal, valid instance
bytes[bytes.length - 1] = 0;                 // change the last byte of the int: 1 becomes 0

Range corrupted = (Range) new ObjectInputStream(
        new ByteArrayInputStream(bytes)).readObject();

System.out.println(corrupted.value());       // 0: the check in the constructor never ran
```

This mirrors the documented `Period` attack (Effective Java, Item 76): a class with a real invariant (`start` before `end`) becomes constructible in an invalid state purely by editing its serialized bytes, because `readObject` — not the constructor — is what actually produces the instance.

### Records do not have this problem

```java
public record Range(int value) implements Serializable {
    public Range {
        if (value <= 0) {
            throw new IllegalArgumentException("value must be positive");
        }
    }
}
```

A record is always rebuilt **through its canonical constructor**. I changed the same byte in this version, and `readObject()` threw `InvalidObjectException: value must be positive`. If you need `Serializable` for a value class, use a record: it does what the two techniques below do by hand.

### Defensive `readObject`

`readObject` is effectively another public constructor, so it needs the same discipline: validate invariants, and defensively copy any field that holds a reference to a mutable object the caller must not be able to reach.

```java
public final class Period implements Serializable {
    private Date start;
    private Date end;

    public Period(Date start, Date end) {
        this.start = new Date(start.getTime());
        this.end = new Date(end.getTime());
        if (this.start.compareTo(this.end) > 0) {
            throw new IllegalArgumentException(start + " after " + end);
        }
    }

    private void readObject(ObjectInputStream s)
            throws IOException, ClassNotFoundException {
        s.defaultReadObject();

        // defensively copy — otherwise a crafted stream can hand the caller
        // a live reference to these Date fields and mutate Period after the fact
        start = new Date(start.getTime());
        end = new Date(end.getTime());

        // re-check the invariant the constructor enforces
        if (start.compareTo(end) > 0) {
            throw new InvalidObjectException(start + " after " + end);
        }
    }
}
```

Both steps matter and in that order: copy first, then validate the copies — validating before copying leaves a window where a second, still-mutable reference to the original fields can be extracted from the stream before the check runs. Without the copy, an attacker who can append extra references into the stream can obtain the live `Date` objects backing `start`/`end` and mutate a `Period` after construction, even though its fields look immutable from the public API.

### The serialization proxy pattern

Defensive `readObject` still has to be gotten right for every invariant, and final fields can't be reassigned inside it — the `Period` example above had to give up `final` to make the copy possible. The serialization proxy pattern sidesteps this: a private static nested class captures the enclosing class's logical state, and the enclosing class delegates all actual construction back through its normal, invariant-enforcing constructor.

```java
public final class Period implements Serializable {
    private final Date start;
    private final Date end;

    public Period(Date start, Date end) {
        this.start = new Date(start.getTime());
        this.end = new Date(end.getTime());
        if (this.start.compareTo(this.end) > 0) {
            throw new IllegalArgumentException(start + " after " + end);
        }
    }

    // serialize the proxy instead of this instance
    private Object writeReplace() {
        return new SerializationProxy(this);
    }

    // block a forged stream from producing a Period directly
    private void readObject(ObjectInputStream stream) throws InvalidObjectException {
        throw new InvalidObjectException("Proxy required");
    }

    private static class SerializationProxy implements Serializable {
        private final Date start;
        private final Date end;

        SerializationProxy(Period p) {
            this.start = p.start;
            this.end = p.end;
        }

        // rebuild through the real constructor — invariants enforced normally
        private Object readResolve() {
            return new Period(start, end);
        }

        private static final long serialVersionUID = 234098243823485285L;
    }
}
```

Because the proxy's `readResolve` calls `new Period(start, end)`, deserialization goes through exactly the same validation the constructor already performs — there's no separate invariant-checking logic to keep in sync, and `start`/`end` can stay `final`. The pattern doesn't apply to classes clients can extend, and it can't be used if reconstructing the object from within `readResolve` requires calling a method on an object that isn't fully built yet — but for a final, self-contained class with real invariants, it removes the entire category of forged-stream and field-theft attacks described above without hand-written defensive checks.

### The current, JDK-native mitigation: `ObjectInputFilter`

The attacks above assume the attacker can only corrupt data belonging to a class you already expect. A worse variant — deserialization-based remote code execution via "gadget chains" — chains together `readObject` methods from classes already on the classpath to execute arbitrary code, and no amount of defensive coding inside your own classes stops it, because the malicious behavior lives in someone else's class. This is why Oracle's current secure-coding guidance treats deserializing untrusted data as inherently dangerous regardless of how carefully any single class is written.

The JDK's answer is `ObjectInputFilter`, added in JDK 9 by JEP 290 ("Filter Incoming Serialization Data"). It lets an `ObjectInputStream` reject classes, array sizes, graph depth, or stream length before an object is instantiated:

```java
ObjectInputFilter filter =
        ObjectInputFilter.Config.createFilter("com.example.*;java.base/*;!*");

ObjectInputStream ois = new ObjectInputStream(inputStream);
ois.setObjectInputFilter(filter);   // reject anything not explicitly allowed
```

The pattern `com.example.*;java.base/*;!*` allows classes in `com.example` and in the `java.base` module, and rejects (`!*`) everything else — an allowlist rather than a blocklist, which is the safer default for untrusted input.

JDK 17 extended this with JEP 415 ("Context-Specific Deserialization Filters"), which added a process-wide, configurable filter *factory* — a `BinaryOperator<ObjectInputFilter>` invoked whenever any `ObjectInputStream` is created, so an application can install one global policy (or vary it per context) instead of remembering to call `setObjectInputFilter` on every stream individually:

```java
ObjectInputFilter.Config.setSerialFilterFactory(
        (current, next) -> next == null ? policy : ObjectInputFilter.merge(next, policy));
```

A static, process-wide filter can also be set without touching any code, via `-Djdk.serialFilter=...` on the command line or the `jdk.serialFilter` system property — useful for locking down deserialization in code you don't control the source of.

Two details that I tested:

- Use `merge`. A factory that returns only `next` lets any stream that sets its own filter escape the global policy: with it, a class that the policy forbade was read normally.
- Set the factory when the application starts. After the first `ObjectInputStream` is created, the call throws `IllegalStateException: Cannot replace filter factory`.

## Trade-offs

- **Accepting the default serialized form locks in your internal field layout as public API.** Renaming or restructuring a field later can break deserialization of instances written by an older version of the class.
- **Defensive `readObject` requires giving up `final` on any field you need to reassign after copying** — `Period`'s `start`/`end` had to become non-final in the Effective Java example specifically so `readObject` could rebind them to fresh `Date` copies.
- **The serialization proxy pattern doesn't work for extendable classes or self-referential object graphs** — it needs the enclosing class to be effectively final, and `readResolve` can't safely call back into a not-yet-reconstructed object.
- **`ObjectInputFilter` allowlists must be maintained as the class graph changes** — a filter pattern like `com.example.*;java.base/*;!*` needs updating whenever a legitimately deserialized class is added, or deserialization starts failing for valid data too.
- **A single-element enum remains the preferred way to keep a serializable singleton safe against forged streams** — writing a manual `readResolve` on a non-enum singleton is fragile (Effective Java's `ElvisStealer` attack shows a crafted stream stealing a reference to the "impersonator" instance before `readResolve` runs); see the enum-singleton coverage in `singleton-and-noninstantiable-classes` rather than reintroducing that mechanism here.

## Lab

In this lab you get two `Serializable` classes, `Quantity` and `Reservation`, each with a real invariant in its constructor and no defense against deserialization. Your job is to harden both with the two techniques from the article. The core idea is to feel that `ObjectInputStream.readObject()` builds the object straight from bytes and never calls the constructor, so any invariant the constructor enforces is silently skipped unless you defend it.

**The scenario**

A tampered byte stream can produce an object the constructor would never let exist.

- `Quantity`: holds an `amount` that must not be negative. It will defend itself with its own `readObject` that re-validates the field.
- `Reservation`: holds `seats`, which must be positive. It will use the serialization proxy pattern: a private nested `SerializationProxy` is what actually gets serialized.
- `SerializationSafetyTest`: really serializes and deserializes, corrupts the bytes through reflection (you only read that, you do not write it) and checks the outcome.

**What you will do, step by step**

1. **Defend `Quantity` (TODO-00 and TODO-01).** In `readObject`, read the default fields with `defaultReadObject()` and then check again that `amount` is not negative. If it is, throw `InvalidObjectException`, not `IllegalArgumentException`, which is the exception that belongs to deserialization.
2. **Change `Reservation`'s serialized form (TODO-02).** In `writeReplace()`, return a `SerializationProxy` in place of the reservation itself, so the stream never carries the class's real field layout.
3. **Block the direct path (TODO-03).** In `readObject()`, always throw `InvalidObjectException`. A forged stream that tries to produce a `Reservation` directly, bypassing the proxy, must be refused.
4. **Rebuild through the constructor (TODO-04).** In `SerializationProxy.readResolve()`, call `new Reservation(seats)`. That way the invariant is enforced exactly like for any other caller, with no second copy of the validation to keep in sync.

**How you know you are done**

`mvn test` is all green. You should be able to explain why the proxy is sturdier than re-validating field by field, and what would happen to `Quantity` if `readObject` only called `defaultReadObject()`.

**Optional challenges**

- **TODO-05:** declare a `private static final long serialVersionUID` on `Quantity` to pin its serial form explicitly, instead of relying on the compiler-generated value, which changes whenever the class's shape changes.

**Prerequisites:** constructors and invariants, checked exceptions and basic reflection (`Class`, `Field`, `setAccessible`), only to read the tests.

**How to run it:** clone the repository, go into `java-concepts/serialization-risks-and-safer-alternatives` and run `mvn test` (or, from the root, `mvn -pl java-concepts/serialization-risks-and-safer-alternatives test`). The methods throw `UnsupportedOperationException` until you implement them, and the red tests are your checklist.

## Documentation Links

- [Serializable — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/io/Serializable.html) — doc
- [ObjectInputStream — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/io/ObjectInputStream.html) — doc
- [ObjectInputFilter — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/io/ObjectInputFilter.html) — doc
- [JEP 290: Filter Incoming Serialization Data](https://openjdk.org/jeps/290) — doc
- [JEP 415: Context-Specific Deserialization Filters](https://openjdk.org/jeps/415) — doc
- [Java Object Serialization Specification](https://docs.oracle.com/en/java/javase/25/docs/specs/serialization/index.html) — doc
- [Secure Coding Guidelines for Java SE — Serialization](https://docs.oracle.com/pls/topic/lookup?ctx=javase25&id=secure_coding_guidelines_javase) — doc
