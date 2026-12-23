---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

For almost 30 years, the first Java program needed a class, `public static void`, an array of `String` and `System.out`, all before printing one line. None of it is about the problem. In "Growing a Language" (1999), Guy Steele argued that a language should start small and be able to grow with its users. Java 25 applies the idea to the first program: it starts as one method, and it grows into a full application without any line being thrown away.

Two final features of Java 25 make that possible. **JEP 512** brings compact source files and instance `main` methods. **JEP 511** brings `import module`, which imports every package a module exports. This concept covers the rules of both, including the compile errors they create, all reproduced on JDK 25.

## Use Cases

- **Teaching and learning**, introducing `class`, `static` and `public` when they are needed.
- **Scripts and small tools**, run straight from source with `java Tool.java`.
- **Trying an API** in one file, without a build project.
- **The Java 25 certification exam**, where the launch and import rules are natural question material.

## Deep Dive

### The smallest program

```java
void main() {
    IO.println("Hello");
}
```

```
$ java Hello.java
Hello
```

The file declares no class, so the compiler creates one. `javap` shows it:

```
final class Hello {
  Hello();
  void main();
}
```

It is `final`, it lives in the unnamed package, and it extends `Object`. Fields, methods, records and other types declared in the file become members of it:

```java
int n = 0;
int next() { return ++n; }
record P(int x) {}

void main() {
    next();
    IO.println(next() + " " + new P(3));   // 2 P[x=3]
}
```

A compact source file cannot have a `package`:

```
error: compact source file should not have package declaration
```

### Which main the launcher picks

`main` no longer has to be `public`, `static`, or receive arguments. When there is a choice, the launcher looks first for `main(String[])` and only then for `main()`:

| Class has | Runs |
|---|---|
| `void main(String[] a)` and `void main()` | the one with `String[]` |
| `static void main()` and `void main(String[] a)` | the one with `String[]`, even though it is an instance method |
| only `private void main()` | error |

If the chosen method is an instance method, the launcher creates the object with the constructor that has no parameters. Without one, it fails:

```
error: can't find no argument constructor in class: Ctor
error: can't find main(String[]) or main() method in class: Priv
```

These rules apply to any class, not only to compact files.

### The IO class

`java.lang.IO` has `print`, `println` and `readln`. As it is in `java.lang`, it needs no import, but the name `IO` is required:

```java
void main() { println("Hello"); }     // error: cannot find symbol
```

In earlier previews, `println` alone worked. In the final version it does not, and many examples on the internet are out of date. To write it that way, ask for it: `import static java.lang.IO.println;`.

### Automatic imports, in compact files only

A compact file behaves as if it started with `import module java.base;`. `List`, `Path`, `Collectors` and `Duration` just work:

```java
void main() {
    String name = IO.readln("Name? ");
    IO.println(List.of("Hello", name).stream().collect(Collectors.joining(", ")));
}
```

As soon as you write `class` around the code, that stops: `List` becomes `cannot find symbol`, and the import has to be written.

### import module

```java
import module java.base;
import module java.sql;
```

One line imports, on demand, all the packages the module exports, plus those of the modules it requires *transitively*. It does not require your code to be a module.

Two surprises:

- **`import module java.sql` does not bring `List`.** Every module depends on `java.base`, but that dependency is not transitive. In a normal class, import `java.base` as well.
- **`import module java.se` may need an option.** In a file run from source, the result was `error: unnamed module does not read: java.se`, and `--add-modules java.se` solved it.

### Ambiguous names

The more packages you import, the more names collide:

```java
import module java.base;
import module java.desktop;

List<String> l = List.of("x");
```

```
error: reference to List is ambiguous
  both class java.awt.List in java.awt and interface java.util.List in java.util match
```

The same happens to `Date` with `java.base` and `java.sql`. And there is a collision inside `java.base` itself, so it shows up in a compact file with no import at all:

```
void main() { X509Certificate c = null; }
error: reference to X509Certificate is ambiguous
  both class javax.security.cert.X509Certificate ... and class java.security.cert.X509Certificate ... match
```

The most specific import wins. Any of these solves the first example:

```java
import java.util.List;   // one type: the most specific
import java.util.*;      // one package: still beats a module
```

The order is: single type, then package, then module.

### Growing the program

- **More than one file.** `java App.java` compiles the other files it needs in the same directory, with no build.
- **Becoming a class.** Wrap the code in `class App { ... }`, add the imports, and optionally `package`. The methods do not change.
- **Startup time.** The source launcher compiles on every run. For `Hello`, the median of 9 runs was 197 ms from source and 20 ms from the compiled class. Compile what you run often.

## Trade-offs

- **Less ceremony, fewer signs.** In a one-file script, the class name and `static` were noise. In an application they are information, and the compact form saves nothing.
- **`import module` is convenient in a script and questionable in a large codebase.** The reader cannot tell where a type came from, and a new class in a module can make a name ambiguous when the JDK is updated:
  ```java
  import module java.base;      // script, prototype, class
  import java.util.List;        // long-lived production code
  ```
- **The implicit class is not an API.** Do not use its name in other files. When something else needs to call the code, declare the class.
- **`IO` is for the console.** It has no levels, no destination and no format. In a service, use a logger.
- **Old tools do not understand it.** A linter, a formatter or an IDE from before Java 25 reports a syntax error in a file with no class.

## Documentation Links

- [JEP 512: Compact Source Files and Instance Main Methods](https://openjdk.org/jeps/512) - doc
- [JEP 511: Module Import Declarations](https://openjdk.org/jeps/511) - doc
- [Growing a Language (Steele, 1999)](https://doi.org/10.1023/A:1010085415024) - paper
- [java.lang.IO (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/IO.html) - doc
