---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

The complete JDK has compiler, tools and 69 modules. Your application uses a few of them. `jlink` assembles a Java **only with what you need**:

| Java | Size |
|---|---|
| Complete JDK | 253 MB |
| Several modules of a typical server, compressed | 62 MB |
| Only `java.base` and a small application | 54 MB |
| The same, compressed | **41 MB** |

It has a cost: what is missing **does not always give an error**. In the small one, the price in Brazilian reais came out as `R$ 1,234.50`, with the comma and the period swapped.

## Use Cases

- Smaller container images, which are downloaded faster.
- Delivering a program to someone who does not have Java installed.
- Having fewer parts in production, and fewer security warnings.

## Deep Dive

I ran everything with Java 25.

### 1. Find out which modules you need

```bash
jdeps --print-module-deps --ignore-missing-deps -q \
      --class-path 'lib/*' --multi-release 25 app.jar
# java.base,java.sql
```

`jdeps` reads the compiled code and lists the modules. It **does not see** what is used by reflection or by configuration. So the list is a starting point.

### 2. Assemble it

```bash
jlink --add-modules java.base,java.sql \
      --strip-debug --no-header-files --no-man-pages \
      --compress zip-9 --output my-java

my-java/bin/java -jar app.jar
```

The application stays the same: a common jar runs on this smaller Java. You do not need to have a `module-info.java`.

### 3. Test: what is missing

A forgotten module gives a clear error, when you reach the line that uses it:

```text
NoClassDefFoundError: java/sql/DriverManager
```

But the languages are in a separate module, `jdk.localedata`, and `jdeps` does not list it. Without it, only English is left, and nothing warns you:

| Java | Price | Date |
|---|---|---|
| Complete | `R$ 1.234,50` | `quinta-feira, 24 de dezembro` |
| Without `jdk.localedata` | `R$ 1,234.50` | `Thu, 24 de Dec` |

The solution, taking only the language you use:

```bash
jlink --add-modules java.base,java.sql,jdk.localedata \
      --include-locales pt \
      --strip-debug --no-header-files --no-man-pages --output my-java
```

It continued with 54 MB. With all the languages, it goes to 80 MB. Pay attention to the code: for Brazil it is `pt`. With `pt-BR`, `jlink` answers `No matching locales found`.

### In a Dockerfile

```dockerfile
FROM eclipse-temurin:25 AS build
RUN jlink --add-modules java.base,java.sql,jdk.localedata --include-locales pt \
    --strip-debug --no-header-files --no-man-pages --compress zip-9 --output /my-java

FROM debian:stable-slim
ENV LANG=C.UTF-8
COPY --from=build /my-java /opt/java
COPY app.jar /app.jar
CMD ["/opt/java/bin/java", "-jar", "/app.jar"]
```

Without the `LANG` line, what is outside plain English is printed wrong: the price came out as `R$?1.234,50`.

The two images must use the same type of system. A Java assembled on Debian does not run on Alpine.

### With modules of your own

If your application has a `module-info.java`, it can go inside too, with `--launcher`. But then **all** the libraries need to be real modules:

```text
Error: automatic module cannot be used with jlink: old.lib
```

As almost every project has one that is not, the way with the jar outside is the most common.

## Trade-offs

- **Security updates are up to you**: a new version of Java does not reach this copy. Assemble the image again from time to time.
- **Size is not speed**: this reduces the download, not the start of the application. For the start, see the [AOT cache](project-leyden-aot-cache).
- **Compare with a ready JRE image**: `eclipse-temurin:25-jre` is already smaller than the JDK, without any work. Measure the difference in your case.
- **Test what depends on language, certificates and drivers**: it is where what is missing hides.

## Documentation Links

- [The jlink Command — Java SE 25 Tools Reference](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jlink.html) — doc
- [The jdeps Command — Java SE 25 Tools Reference](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jdeps.html) — doc
- [JEP 282: jlink: The Java Linker](https://openjdk.org/jeps/282) — doc
- [JEP 493: Linking Run-Time Images without JMODs](https://openjdk.org/jeps/493) — doc
- [Creating Runtime and Application Images with jlink — dev.java](https://dev.java/learn/jlink/) — doc
