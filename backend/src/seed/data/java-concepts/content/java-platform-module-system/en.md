---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

In Java, `public` means "everybody can use it". In a library, this is a problem: internal classes need to be `public` to be used between packages, and then anyone starts depending on them.

A **module** solves this. I created a public class, `Tax`, in an internal package, and tried to use it from another module:

| Where the program runs | Result |
|---|---|
| With modules | Does not compile: `package shop.prices.internal is not visible` |
| Without modules (classpath) | Works, as if nothing were wrong |

This lesson shows how to write one, and also how to understand the errors about modules that appear even in projects that **have none**.

## Use Cases

- Publishing a library and hiding what is internal.
- Understanding an `InaccessibleObjectException`.
- Assembling a smaller Java with [jlink](jlink-custom-runtime-images).

## Deep Dive

I ran everything with Java 25.

### The `module-info.java` file

It stays at the root of the code. The one of the library:

```java
module shop.prices {
    exports shop.prices.api;      // only this package can be seen
}
```

And the one of whoever uses it:

```java
module shop.app {
    requires shop.prices;         // I need that one
}
```

| Word | Means |
|---|---|
| `requires` | I need this module |
| `requires transitive` | Whoever uses me also receives it |
| `exports` | This package can be used from outside |
| `opens` | This package can be read by reflection |
| `uses` and `provides` | I look for, or offer, an implementation |

### The error comes earlier

I took the library away and ran the program:

| | When it fails |
|---|---|
| With modules | **Before starting**: `Module shop.prices not found, required by shop.app` |
| Classpath | Only on reaching the line that uses the class: `NoClassDefFoundError` |

On the classpath, this could be hours later, in production.

### `exports` does not allow reflection

Libraries such as Hibernate and Jackson read private fields. With a module, this fails:

```text
InaccessibleObjectException: Unable to make field private int shop.prices.api.Prices.secret
accessible: module shop.prices does not "opens shop.prices.api" to module shop.app
```

The message already says the solution: add `opens shop.prices.api;`. The compiler does not warn about this. It only appears when running.

### The error that appears without having a module

Java itself is divided into modules: there are 69 of them. So a program without any `module-info.java` also gets this error, when some old library tries to read the inside of the JDK:

```text
InaccessibleObjectException: ... module java.base does not "opens java.lang" to unnamed module
```

`unnamed module` is your code: everything that comes from the classpath. The right solution is to **update the library**. While this is not possible, open the door by hand:

```bash
java --add-opens java.base/java.lang=ALL-UNNAMED -jar app.jar
```

### Libraries without a module

A common jar placed on the module path becomes an **automatic module**: its name comes from the name of the file, and it exports everything. It works to compile and to run, but `jlink` does not accept it.

## Trade-offs

- **An application does not need it**: Spring Boot runs on the classpath, and most projects are like this. To separate parts of an application, see [Spring Modulith](/spring-concepts/spring-modulith-application-modules-and-verification).
- **For a library it is worth it**: whoever uses it only sees what you promised to maintain.
- **Two modules cannot have the same package**: with old libraries, this happens and prevents the program from starting.
- **Many `--add-opens` are a debt**: write down the reason for each one, and take it out when you update.

## Documentation Links

- [Understanding the Module System — Java SE developer guide](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/module-summary.html) — doc
- [JEP 261: Module System](https://openjdk.org/jeps/261) — doc
- [jlink — Java SE Tools Reference](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jlink.html) — doc
