---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

An annotation by itself does nothing. Someone needs to read it: at runtime, by reflection, or **during compilation**, by an annotation processor. The second way generates ordinary code, which the compiler checks and which costs nothing at runtime. It is how MapStruct, Dagger and Micronaut work, and it is the door through which Lombok comes in.

It also serves to reject code. The Checker Framework (Papi and colleagues, 2008) uses a compiler plug-in to add checks to Java types, such as "this value is never null", without changing the language.

This concept writes a small processor, and shows two situations in which the tools fail in a confusing way. The outputs come from Java 25.

## Use Cases

- **Generating repetitive code**: builders, mappers between objects, factories.
- **Checking rules at compile time** that would only fail in production.
- **Replacing reflection**, for faster startup and native images.
- **Understanding build errors** with Lombok and MapStruct.

## Deep Dive

### A processor

The annotation, which exists only in the source code:

```java
@Retention(RetentionPolicy.SOURCE)
@Target(ElementType.TYPE)
public @interface Builder {}
```

The processor receives the elements annotated and writes a new file:

```java
@SupportedAnnotationTypes("p.Builder")
public class BuilderProcessor extends AbstractProcessor {

    @Override public SourceVersion getSupportedSourceVersion() { return SourceVersion.latestSupported(); }

    @Override
    public boolean process(Set<? extends TypeElement> annotations, RoundEnvironment round) {
        for (Element e : round.getElementsAnnotatedWith(Builder.class)) {
            if (e.getKind() != ElementKind.RECORD) {
                processingEnv.getMessager().printMessage(Diagnostic.Kind.ERROR, "@Builder is only for records", e);
                continue;
            }
            writeBuilder((TypeElement) e);   // processingEnv.getFiler().createSourceFile(...)
        }
        return true;
    }
}
```

It is registered in `META-INF/services/javax.annotation.processing.Processor`. With `@Builder record Order(int id, String customer) {}`, this came out:

```java
public final class OrderBuilder {
    private int id;
    public OrderBuilder id(int value) { this.id = value; return this; }
    private java.lang.String customer;
    public OrderBuilder customer(java.lang.String value) { this.customer = value; return this; }
    public Order build() { return new Order(id, customer); }
}
```

The processor does not run at runtime: only `Order`, `OrderBuilder` and `Main` are in the output folder.

### Rounds

A generated file may also have annotations. That is why the compiler works in rounds, until nothing new appears:

```
round: [app.Order, app.Main]   last=false
round: [app.OrderBuilder]      last=false
round: []                      last=true
```

### An error with a line number

Applied to an ordinary class, the processor rejects it, and the message points to the place:

```
Bad.java:2: error: @Builder is only for records
@p.Builder class NotARecord {}
           ^
```

It is the great advantage over reflection: the mistake appears on the programmer's screen, and not in production.

### Trap 1: the processor that did not run

With the processor only on the classpath, on Java 25:

```
Main.java:2: error: cannot find symbol
  symbol:   class OrderBuilder
```

No mention of the processor. Up to Java 22, `javac` ran whatever it found on the classpath. Since Java 23 it does not, because any dependency could run code in your build. Say explicitly which ones may run:

```xml
<plugin>
    <groupId>org.apache.maven.plugins</groupId>
    <artifactId>maven-compiler-plugin</artifactId>
    <configuration>
        <annotationProcessorPaths>
            <path>
                <groupId>org.mapstruct</groupId>
                <artifactId>mapstruct-processor</artifactId>
                <version>1.6.3</version>
            </path>
        </annotationProcessorPaths>
    </configuration>
</plugin>
```

In Gradle, it is the `annotationProcessor` configuration. In `javac`, `-processorpath`.

### Trap 2: Lombok and MapStruct together

MapStruct reads the getters and setters to generate the mapper. If Lombok has not created them yet, there is nothing to map. With both in `annotationProcessorPaths`:

| Configuration | Build | Result for id 7 and customer "ana" |
|---|---|---|
| without `lombok-mapstruct-binding` | **success** | `0 null` |
| with `lombok-mapstruct-binding` | success, with a warning | `7 null` |
| with the binding and `@Mapping` for the different name | success | `7 ana` |

The first line is the worst case: it compiles, passes, and delivers an empty object. In the second, a field with a different name was left out, and MapStruct only warned. Turn the warning into an error:

```xml
<compilerArgs>
    <arg>-Amapstruct.unmappedTargetPolicy=ERROR</arg>
</compilerArgs>
```

```
[ERROR] M.java:[5,37] Unmapped target property: "customerName".
```

### Lombok is different

The standard API only allows **creating** files. Lombok **changes** the class being compiled, using internal parts of the compiler. That is why it can put a getter inside your class, and also why it may need a new version at each Java release. For data carriers, a `record` solves most cases without any tool.

## Trade-offs

- **Generated code or reflection.** The generated one fails early, is fast and can be read in the debugger. Reflection is more flexible, for types that are only known at runtime.
- **The build gets slower.** Each processor adds rounds. In large projects, look at whether it supports incremental compilation in Gradle.
- **A processor is code that runs on your machine.** It has the same permissions as the build. Treat the list as you treat dependencies: few, and with a fixed version.
- **Do not write one for a single case.** A processor needs tests and maintenance at each Java version. It pays off when the repetition is large and the rule is stable.

## Documentation Links

- [Practical Pluggable Types for Java (Papi, Ali, Correa, Perkins and Ernst, ISSTA 2008)](https://homes.cs.washington.edu/~mernst/pubs/pluggable-checkers-issta2008.pdf) - paper
- [javax.annotation.processing, Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.compiler/javax/annotation/processing/package-summary.html) - doc
- [The javac Command](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javac.html) - doc
- [MapStruct Reference Guide](https://mapstruct.org/documentation/stable/reference/html/) - doc
