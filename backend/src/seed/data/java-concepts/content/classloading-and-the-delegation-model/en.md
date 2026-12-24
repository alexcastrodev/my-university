---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Java does not load all the classes at the beginning. It loads each one **when it is used for the first time**, and whoever does this is a **class loader**. Normally you do not notice. Until a message like this appears:

```text
ClassCastException: Cannot cast Plugin to Plugin
```

This lesson explains how a class arrives in the memory, and the three errors that come from there.

## Use Cases

- Understanding `NoClassDefFoundError` and `ClassNotFoundException`.
- Discovering why a class "is not the same as itself".
- Discovering why the memory grows at each redeploy or plugin loaded.

## Deep Dive

I ran everything with Java 25.

### Who loads what

There are three loaders. Each one asks the one above **before** looking for it itself:

```mermaid
flowchart TD
    A["Application: your code and libraries"] -->|asks first| P["Platform: other modules of the JDK, such as java.sql"]
    P -->|asks first| B["Bootstrap: java.base, such as String"]
```

That is why nobody can put a fake `String` in your program: the question always reaches the top first. I tried to create a class in the `java.lang` package, and received `Prohibited package name: java.lang`.

### When the `static` block runs

Only at the first real use, and once:

| Code | Did `static { }` run? |
|---|---|
| Reading a constant: `static final int X = 5` | No: the compiler has already copied the 5 |
| `Lazy.class` | No |
| Reading a common static field | **Yes** |

### The two errors that look alike

| | `ClassNotFoundException` | `NoClassDefFoundError` |
|---|---|---|
| Who asked | Your code, by name: `Class.forName("...")` | Java itself, on reaching a line that uses the class |
| Common cause | Wrong name, or driver missing | It was there when compiling, and is not when running |

### `NoClassDefFoundError` with the class present

There is a second cause, which misleads a lot of people:

```java
class Settings {
    static final String URL = load();       // runs at the first use

    static String load() {
        throw new IllegalStateException("no config");
    }
}
```

| Use | Error |
|---|---|
| 1st | `ExceptionInInitializerError`, caused by `no config` |
| 2nd onwards | `NoClassDefFoundError: Could not initialize class Settings` |

The class is there. What failed was its `static`, and Java does not try again. **Look for the first error in the log**: it has the real cause.

### The same class, twice

For Java, a class is its name **plus its loader**. I loaded the same file with two loaders:

```java
var one = new URLClassLoader(urls).loadClass("Plugin");
var two = new URLClassLoader(urls).loadClass("Plugin");

one == two;                                   // false
two.cast(one.getConstructor().newInstance());  // Cannot cast Plugin to Plugin
```

They are two different classes, each with its own `static` fields. It happens in application servers, plugin systems and tools that reload code. The solution is to have the shared type loaded only once, by a loader above both.

### The leak: one object holds everything

Each object knows its class, the class knows its loader, and the loader knows all the classes that it loaded. I loaded a plugin with 5 MB of static data, 20 times, and closed the loaders:

| I kept | Loaders in memory | Memory |
|---|---|---|
| Nothing | 0 | 14 MB |
| One small object of each | **20** | **120 MB** |

The usual suspects are a `ThreadLocal`, a thread that never ended, or a listener that was not removed.

## Trade-offs

- **You almost never need to write one**: `URLClassLoader` already loads jars, and `ServiceLoader` finds implementations.
- **Loading a plugin is running someone else's code**: it can do everything that your program can. A class loader is not a security barrier.
- **Heavy work in a `static` is a risk**: if it fails, the class is lost until the program restarts. Prefer to do it in an object, where the error can be handled.

## Documentation Links

- [The Java Virtual Machine Specification — Chapter 5: Loading, Linking, and Initializing](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-5.html) — doc
- [ClassLoader — Java SE 25 API Documentation](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ClassLoader.html) — doc
