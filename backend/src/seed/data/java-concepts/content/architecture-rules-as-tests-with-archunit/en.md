---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

"The domain does not depend on the database" is written on the wiki. Six months later, there are eleven imports that say otherwise. Nobody decided this: each one was small, and passed in a review on a Friday.

A rule that nobody checks is a wish. **ArchUnit** reads the compiled classes and turns the rule into a JUnit test, which fails in the build with the line of the violation.

This concept writes four rules, shows what each one found, and how to adopt this in a system that already has hundreds of violations.

## Use Cases

- **Layers or hexagons**: who can depend on whom.
- **No cycles** between packages.
- **Banning a call**: `Instant.now()` in the domain, `System.out`, an old library.
- **A migration in progress**: the old package can only shrink.

## Deep Dive

### The rules

```java
@AnalyzeClasses(packages = "shop", importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {

    @ArchTest
    static final ArchRule domain_is_independent =
            noClasses().that().resideInAPackage("..domain..")
                    .should().dependOnClassesThat().resideInAnyPackage("..infra..", "..web..")
                    .because("the business rules must not know the database (ADR 7)");

    @ArchTest
    static final ArchRule no_cycles = slices().matching("shop.(*)..").should().beFreeOfCycles();

    @ArchTest
    static final ArchRule clock_is_injected =
            noClasses().that().resideInAPackage("..domain..").should().callMethod(Instant.class, "now");
}
```

The dependency is `com.tngtech.archunit:archunit-junit5`, only for tests. In a project with three packages, the message says exactly where:

```text
Rule 'no classes that reside in a package '..domain..' should depend on classes that reside
in any package ['..infra..', '..web..'], because the business rules must not know the database (ADR 7)' was violated (1 times):
Field <shop.domain.Order.table> has type <shop.infra.OrderTable> in (Order.java:0)
```

Write the `because`. Whoever sees this failure will probably be someone who joined last month, and the reason is what teaches. Pointing to the decision record is even better: see `architecture-decision-records-and-conways-law`.

### Cycles

The second rule found something that nobody would see by reading one file:

```text
Cycle detected: Slice domain -> Slice infra -> Slice domain
  1. Field <shop.domain.Order.table> has type <shop.infra.OrderTable>
  2. Method <shop.infra.OrderTable.load()> has return type <shop.domain.Order>
```

Two packages that depend on each other are, in practice, only one: you cannot understand, test or move one without the other. This is the most valuable rule to turn on first, because it does not depend on which architecture you chose.

### A rule with a typo

I wrote `"..domian.."` on purpose. A rule about a package that does not exist has no violation, so it should pass forever, silently. ArchUnit **fails**:

```text
Rule '...' failed to check any classes.
```

This protects also against the day when someone renames the package. If it is really expected to be empty, say so with `allowEmptyShould(true)`.

### In old code: freeze it

Turning on the rule in a system with 300 violations gives a red build and a rule turned off on the same day. `freeze` records the ones of today and only complains about the new ones:

```java
@ArchTest
static final ArchRule frozen = freeze(domain_is_independent);
```

```properties
# src/test/resources/archunit.properties
freeze.store.default.path=arch-store
freeze.store.default.allowStoreCreation=true
```

In the first run, with one violation, the test passed and created a file with it. I added a `Refund` class that also uses the database, and the test failed, showing **only** the new one:

```text
Field <shop.domain.Refund.t> has type <shop.infra.OrderTable> in (Refund.java:0)
```

The file goes into git. When someone fixes an old one, it leaves the list by itself, and cannot come back. In CI, set `allowStoreCreation=false`: without the file, it would create a new one and accept everything.

### What it does not see

It reads bytecode, so what is not there escapes:

- **Reflection.** `Class.forName("shop.infra.OrderTable")` passed. The same goes for a name in a configuration file.
- **Constants.** The compiler copies the value of a `static final int` to whoever uses it, and the dependency disappears.
- **The database.** Two modules that write in the same table are coupled, and no `import` shows it.

### Other ways of closing the door

| | When it warns | What it closes |
|---|---|---|
| package-private class | when compiling | the package |
| Maven or Gradle module | when compiling | the dependency between modules |
| JPMS (`module-info`) | when compiling and running | packages not exported |
| Spring Modulith | in the test | modules of a Spring application |
| ArchUnit | in the test | any rule that you can write |

The earlier the better. If a class can be package-private, do not write a rule: remove the `public`. ArchUnit is for what the compiler cannot say.

## Trade-offs

- **Few rules, and important ones.** Five that everyone respects are worth more than forty that generate exceptions.
- **It is not for style.** Names and formatting have cheaper tools.
- **It protects a decision, it does not make one.** Forbidding a bad dependency does not make the design good.
- **An exception in the rule is information.** If the third one appeared, maybe the rule is wrong. Change it, and record why.
- **It costs almost nothing in time.** The six rules of the example ran in 0.6 s, and the classes are read only once per test class. In a system with thousands of classes it takes some seconds.

## Documentation Links

- [ArchUnit: User Guide](https://www.archunit.org/userguide/html/000_Index.html) - doc
- [ArchUnit on GitHub](https://github.com/TNG/ArchUnit) - doc
