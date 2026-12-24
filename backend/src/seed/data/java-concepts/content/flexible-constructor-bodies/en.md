---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Until Java 24, the first line of a constructor had to be `super(...)` or `this(...)`. This created a strange problem:

```java
class Base {
    Base() { System.out.println(describe()); }
    String describe() { return "base"; }
}

class Customer extends Base {
    final String name;

    Customer(String name) {
        super();                // prints "name=null"
        this.name = name;
    }

    @Override String describe() { return "name=" + name; }
}
```

`new Customer("Ana")` prints **`name=null`**, although `name` is `final` and is always filled in. `Base` runs first, calls `describe()`, and the name has not arrived yet.

Since Java 25, the code can come **before**:

```java
Customer(String name) {
    if (name.isBlank()) {
        throw new IllegalArgumentException("blank name");
    }
    this.name = name;
    super();                    // prints "name=Ana"
}
```

Now it prints `name=Ana`.

## Use Cases

- Checking the arguments before doing anything.
- Filling in the fields before the class above runs.
- Preparing a value that `super(...)` needs, in more than one line.

## Deep Dive

I ran everything with Java 25.

### The two parts

| Part | Where | What it can do |
|---|---|---|
| Before | Above `super(...)` | Use the arguments, and fill in its own fields |
| After | Below `super(...)` | Everything |

If you do not write `super(...)`, it continues to be called at the beginning, as always.

### Failing earlier

In the test, the class above opens a connection. I passed an invalid argument:

| Where the check is | Connections opened |
|---|---|
| After `super()` | 1, for nothing |
| Before `super()` | **0** |

### What cannot come before

The object does not exist yet, so it cannot be used. I compiled each case:

| Before `super()` | Compiles? |
|---|---|
| `this.name = name` | Yes |
| Calling a `static` method | Yes |
| Reading a field: `int y = i` | No: `cannot reference i before supertype constructor has been called` |
| Calling a method of the object | No, same error |
| Passing `this` to someone | No, same error |
| Filling in a field that already has a value in the declaration | No: `cannot assign initialized field` |
| `return` | No |

### Only one `super`, and outside of any `if`

```java
if (vip) super(1); else super();   // explicit constructor invocation not allowed here
```

Calculate the value first, and call it once: `super(vip ? 1 : 0)`.

### Before Java 25

The way was to hide the check in a `static` method:

```java
Customer(String name) {
    super(checked(name));
}
```

It still works, and is the way out if your library needs to run on Java 21.

## Trade-offs

- **It does not correct the cause**: a constructor that calls a method that can be overridden is a trap. If the class above is yours, take this call out. See [composition instead of inheritance](composition-over-inheritance).
- **Little code before**: check and fill in. If the constructor has to fetch data, use a method that creates the object.
- **It needs Java 25** to compile **and** to run.

## Documentation Links

- [Flexible Constructor Bodies — Java Language Updates, Release 25](https://docs.oracle.com/en/java/javase/25/language/flexible-constructor-bodies.html) — doc
- [JEP 513: Flexible Constructor Bodies (final in JDK 25)](https://openjdk.org/jeps/513) — doc
- [JEP 447: Statements before super(...) (first preview, JDK 22)](https://openjdk.org/jeps/447) — doc
- [Constructor Body — JLS 8.8.7 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-8.html#jls-8.8.7) — doc
- [Constructor Invocations — JLS 8.8.7.1 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-8.html#jls-8.8.7.1) — doc
