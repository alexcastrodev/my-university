---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

`String name` in Java does not say whether `name` can be `null`. The type is the same in both cases, so the answer lives in the documentation, in the memory of whoever wrote it, or in the `NullPointerException` in production.

**JSpecify** is a set of four annotations, agreed between Google, JetBrains, Spring, Uber and others, that says this in the type. **NullAway** is a checker that reads the annotations and makes the build fail when the code does not respect them.

This concept puts the two in a Maven project with Java 25, shows six errors that the compiler accepted, and one that not even the checker caught.

## Use Cases

- **New code**, where turning it on costs almost nothing.
- **Old code**, one package at a time.
- **A library used by others**: the signature starts to say what can be missing.
- **Projects with Spring 7**, whose own API is already annotated.

## Deep Dive

### Invert the default

Writing `@NonNull` on everything would be unbearable. `@NullMarked` on the package inverts it: from there on, **nothing can be null**, except what has `@Nullable`.

```java
// package-info.java
@NullMarked
package shop;

import org.jspecify.annotations.NullMarked;
```

```java
public class Customers {
    record Customer(String name, @Nullable String email) {}

    private final Map<String, Customer> byId = new HashMap<>();

    @Nullable Customer find(String id) { return byId.get(id); }

    String nameOf(String id) { return find(id).name(); }              // error 1
    int emailLength(Customer c) { return c.email().length(); }        // error 2
    Customer create() { return new Customer(null, null); }            // error 3
}
```

`javac` accepts this class without a warning. With NullAway, the build fails:

```text
[16,47] [NullAway] dereferenced expression 'find(id)' is @Nullable
[18,51] [NullAway] dereferenced expression 'c.email()' is @Nullable
[20,45] [NullAway] passing @Nullable parameter 'null' where @NonNull is required
```

It also pointed out a field that nobody initialized, a method that returned `null` without saying so, and one more, which I had not expected:

```java
String body(RestClient http) {
    return http.get().uri("/x").retrieve().body(String.class);
}
```

The response may come without a body. The Spring team annotated this in version 7, and the checker crossed the two pieces of information.

### How to fix it

The checker follows the `if`. After the test, the variable is no longer nullable:

```java
String nameOf(String id) {
    Customer c = find(id);
    return c == null ? "unknown" : c.name();
}
```

For what "can never happen", say so: `Objects.requireNonNull(find(id), "customer " + id)`. It continues to fail, but in the right place and with a message.

### Turning it on in Maven

```xml
<plugin>
  <artifactId>maven-compiler-plugin</artifactId>
  <configuration>
    <compilerArgs>
      <arg>-XDcompilePolicy=simple</arg>
      <arg>--should-stop=ifError=FLOW</arg>
      <arg>-XDaddTypeAnnotationsToSymbol=true</arg>
      <arg>-Xplugin:ErrorProne -XepDisableAllChecks -Xep:NullAway:ERROR -XepOpt:NullAway:OnlyNullMarked=true</arg>
    </compilerArgs>
    <annotationProcessorPaths>
      <path>
        <groupId>com.google.errorprone</groupId>
        <artifactId>error_prone_core</artifactId>
        <version>2.54.0</version>
      </path>
      <path>
        <groupId>com.uber.nullaway</groupId>
        <artifactId>nullaway</artifactId>
        <version>0.14.4</version>
      </path>
    </annotationProcessorPaths>
  </configuration>
</plugin>
```

You also need the `org.jspecify:jspecify` dependency, and a `.mvn/jvm.config` file with the `--add-exports` lines that the Error Prone page lists, because it uses internal parts of the compiler.

`OnlyNullMarked=true` is what makes gradual adoption possible: only packages with `@NullMarked` are checked. I took the `package-info.java` out of the example, and the same code compiled without any error. So start with one package, usually the domain, and advance at your own pace.

### What it does not catch

**A `null` inside a list:**

```java
List<@Nullable String> emails() { ... }

int firstEmail() { return emails().get(0).length(); }   // NullPointerException, and no warning
```

NullAway does not check the types inside `<...>` by default. There is a stricter mode, `JSpecifyMode=true`. With it, an error appeared on the line that builds the list, and the line of `firstEmail` continued to pass. The best solution is not to put `null` in a collection: filter it first.

**What comes from outside.** The annotations disappear when the program runs. `new Customer(null, null)` called by code that is not checked works normally, and so does JSON without the field. Validate at the entrance, with `requireNonNull` in the constructor or Bean Validation.

**Libraries without annotations.** The checker assumes that they do not return `null`.

The authors of NullAway looked at the crashes of Android apps in production that use it. Of the `NullPointerException` that were left, 64% came from libraries that were not checked, 17% from warnings that someone turned off, and none from the shortcuts that the tool takes to be fast. It increased the build time by 15%, against 2.8 to 5.1 times for the previous tools.

### And `Optional`?

They solve different things. `Optional` is for the **return** of a method, when absence is a normal result and you want to chain operations. `@Nullable` is for the rest: fields, parameters, components of a `record`, where `Optional` is not recommended. See `optional-correct-usage`.

There is also a draft of a change in the language itself, with `String!` and `String?`. It has no date. JSpecify was designed thinking about this, and the annotations of today should convert well.

## Trade-offs

- **Turn it on as an error, not as a warning.** Nobody reads warnings after the hundredth.
- **It depends on the inside of the compiler.** On a new version of Java, Error Prone may take some weeks to work. The annotations do not have this problem: they are only annotations.
- **`@SuppressWarnings("NullAway")` is a loan.** Ask for a comment explaining each one.
- **Frameworks that fill in fields by reflection** make noise: the field looks uninitialized. Inject by constructor, and the problem disappears.
- **Kotlin reads the same annotations.** In a mixed project, the gain is double.

## Documentation Links

- [JSpecify: Nullness User Guide](https://jspecify.dev/docs/user-guide/) - doc
- [NullAway: Practical Type-Based Null Safety for Java (2019)](https://arxiv.org/abs/1907.02127) - doc
- [NullAway: installation and options](https://github.com/uber/NullAway) - doc
- [Spring Framework: Null-safety](https://docs.spring.io/spring-framework/reference/core/null-safety.html) - doc
- [JEP draft: Null-Restricted and Nullable Types](https://openjdk.org/jeps/8303099) - doc
