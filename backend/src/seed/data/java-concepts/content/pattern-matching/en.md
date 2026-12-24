---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Understand pattern matching: a `pattern` is a test performed on a value (the `target`) that, when it matches, both confirms the value's shape and extracts data from it into pattern variables — replacing the old "check the type, then cast" idiom with a single expression.

## Use Cases

- Replacing `instanceof` + explicit cast with a single `instanceof` pattern that both checks and binds the variable.
- Branching over a type hierarchy (e.g., a sealed `Shape`) with `switch` pattern labels instead of a chain of `if`/`else instanceof`.
- Destructuring a `record` directly in an `instanceof` or `case` label, pulling out its components without calling each accessor manually.
- Adding extra conditions to a case with `when` guards, without nesting an `if` inside the case body.
- Handling `null` explicitly as its own `case null` label instead of guarding against `NullPointerException` before the `switch`.

## Deep Dive

### instanceof: pattern match vs type comparison

`instanceof` still works as a plain type comparison, but it also acts as the *pattern match operator* when its right operand is a pattern:

```java
if (s instanceof Rectangle r) {
    System.out.println(r.length() * r.width());
}
```

`Rectangle r` here is a **type pattern**: a type plus a single pattern variable. If `s` is a `Rectangle`, the test succeeds and `r` is initialized with `s`, already cast — no separate `(Rectangle) s` needed. If it fails, `r` is simply not in scope.

### Type patterns and generics: only what the compiler can prove

The type arguments do not exist at runtime, so `instanceof` can only check that the object is a `List`, not a `List` of `String`. Starting from an `Object`, the compiler refuses, with or without a variable:

```java
static void plain(Object obj) {
    if (obj instanceof List<String>) { }        // error: Object cannot be safely cast to List<String>
}

static void withPattern(Object obj) {
    if (obj instanceof List<String> list) { }    // same error — the pattern variable changes nothing
}
```

Both fail with `Object cannot be safely cast to List<String>`. But since Java 16 the parameterized type **is accepted** when the declared type already guarantees the elements:

```java
void read(Collection<String> names) {
    if (names instanceof List<String> list) {   // compiles: the elements were already String
        System.out.println(list.get(0));
    }
}
```

Starting from an `Object`, use the unbounded wildcard, or the raw type:

```java
if (obj instanceof List<?> list) {   // legal: unbounded wildcard is reifiable
    System.out.println(list.size());
}

if (obj instanceof List list) {      // legal: raw type is reifiable
    list.add("oops");                // warning: [unchecked] unchecked call to add(E) as a member of the raw type List
}
```

The raw-type pattern compiles cleanly on its own — the `unchecked` warning only appears where the raw type is actually *used* in a way that erasure can't verify (here, `add`), the same rule that already applies to any raw-typed variable outside of pattern matching.

### Record patterns

A **record pattern** pairs a record type with a pattern list matching its components, so it can deconstruct nested data in one step:

```java
record Point(double x, double y) {}

if (obj instanceof Point(double a, double b)) {
    System.out.println(a + b);
}
```

Record patterns nest, so a record of records can be flattened directly in the pattern:

```java
record Line(Point start, Point end) {}

if (obj instanceof Line(Point(double x1, double y1), Point(double x2, double y2))) {
    System.out.println(Math.hypot(x2 - x1, y2 - y1));
}
```

### Pattern matching with switch

Patterns can appear as `case` labels, turning a chain of `instanceof` checks into a single `switch`:

```java
static double getArea(Shape s) {
    return switch (s) {
        case Rectangle r -> r.length() * r.width();
        case Circle c    -> c.radius() * c.radius() * Math.PI;
        default          -> throw new IllegalArgumentException("Unrecognized shape");
    };
}
```

When `Shape` is `sealed` and every permitted subtype has a case, the compiler verifies exhaustiveness on its own and `default` can be dropped.

### Guarded patterns (when)

A `when` clause attaches a boolean condition to a pattern label; the label only matches if the pattern *and* the guard both hold:

```java
switch (obj) {
    case String s when s.length() == 1 -> System.out.println("Short: " + s);
    case String s                      -> System.out.println(s);
    default                             -> System.out.println("Not a string");
}
```

A pattern with a guard can come before a constant that it also matches, and the compiler does not complain. In `case Integer i when i > 0 -> ...` followed by `case 1 -> ...`, the value 1 goes into the first one. Put the constants first.

### Handling null explicitly

A `switch` still throws `NullPointerException` when the value is `null`, **even if it has a `default`**. To handle it, write the case:

```java
switch (obj) {
    case null     -> System.out.println("null!");
    case String s -> System.out.println("String");
    default       -> System.out.println("Something else");
}
```

`null` can only be combined with `default` (`case null, default ->`), never with another pattern label.

### Exhaustiveness with sealed types

Without `sealed`, the compiler cannot know every subtype. A `switch` with patterns that does not cover everything does not compile, and this is true for the expression **and for the statement**:

```java
interface Shape {}
record Circle(double radius) implements Shape {}
record Rectangle(double length, double width) implements Shape {}

static double area(Shape s) {
    return switch (s) {           // error: the switch expression does not cover all possible input values
        case Circle c    -> Math.PI * c.radius() * c.radius();
        case Rectangle r -> r.length() * r.width();
    };
}
```

Sealing `Shape` to exactly these two permitted subtypes lets the compiler prove the `switch` is exhaustive, so it compiles with no `default`:

```java
sealed interface Shape permits Circle, Rectangle {}
record Circle(double radius) implements Shape {}
record Rectangle(double length, double width) implements Shape {}

static double area(Shape s) {
    return switch (s) {           // compiles: Circle + Rectangle cover every permitted subtype
        case Circle c    -> Math.PI * c.radius() * c.radius();
        case Rectangle r -> r.length() * r.width();
    };
}
```

### MatchException on stale recompilation

Add a third permitted subtype to the sealed hierarchy above:

```java
sealed interface Shape permits Circle, Rectangle, Triangle {}
record Triangle(double base, double height) implements Shape {}
```

If `Shape` and `Triangle` are recompiled but the class containing `area(Shape s)` is not, that `.class` file still thinks `Circle`/`Rectangle` are exhaustive. Calling `area(new Triangle(3, 4))` against the stale bytecode compiles fine at the time but throws `MatchException` at runtime — recompiling `area` too turns it back into a compile error demanding a `Triangle` case.

There is a second cause for the same exception: an accessor of the record that throws while the pattern takes it apart. The `MatchException` carries the original as its cause, so look at the `Caused by`.

### Pattern variable scope and fall-through

A pattern variable is only in scope for its own label's guard and body. In colon form, falling through *past* a pattern label into the next one is a compile error, because the next label doesn't see the previous one's variable:

```java
switch (obj) {
    case Character c:
        System.out.println("char");
        // falls through
    case Integer i:              // error: illegal fall-through to a pattern
        System.out.println(i);
}
```

Removing the fall-through (or scoping each case to a `->` arrow, which never falls through) fixes it:

```java
switch (obj) {
    case Character c -> System.out.println("char: " + c);
    case Integer i    -> System.out.println("int: " + i);
    default           -> System.out.println("other");
}
```

## Trade-offs

- **Conciseness vs. familiarity** — pattern matching removes the redundant cast after an `instanceof` check, but reads unfamiliar to developers used to the classic "check then cast" idiom.
- **Exhaustiveness needs sealed types** — `switch` over patterns only skips `default` safely when the target's hierarchy is `sealed`; over a plain interface, a missing `default` is a compile error:

```java
interface Shape {}                     // not sealed
switch (s) {                           // error: not exhaustive, needs default
    case Circle c    -> ...;
    case Rectangle r -> ...;
}
```

- **Recompilation hazard** — if a sealed hierarchy gains a new permitted subtype and only some classes are recompiled, a previously exhaustive `switch` can throw `MatchException` at runtime instead of failing to compile:

```java
sealed interface Shape permits Circle, Rectangle, Triangle {} // Triangle added, area() not recompiled
area(new Triangle(3, 4)); // MatchException at runtime
```

- **Pattern variable scope is narrow** — a variable bound in a `case` label is only in scope for that label's guard and body (or, in colon form, until the end of its statement group), so fall-through past a pattern label is a compile-time error:

```java
case Character c:
    // falls through
case Integer i:   // error: illegal fall-through to a pattern
```

- **Type arguments are not checked at runtime.** From an `Object`, only `List<?>` and the raw `List` are accepted. With `List<?>` you can read the elements as `Object`, and check each one. The raw type lets you put anything in, with only a warning:

```java
if (obj instanceof List<String> list) { }   // error: Object cannot be safely cast to List<String>
```

## Lab

In this lab you get the `Shape` hierarchy ready and the `ShapeCalculator` class with two empty methods. Your job is to write them using pattern matching in `switch`. The core idea is to see, together in one place, three features the article presents separately: the exhaustiveness of a `switch` over sealed types (no `default`), the explicit `case null` and the guarded pattern (`when`).

**The scenario**

Computing areas of geometric shapes and describing objects of varied types.

- `Shape`: a `sealed interface` that permits exactly `Circle`, `Rectangle` and `Triangle`.
- `Circle(double radius)`, `Rectangle(double width, double height)` and `Triangle(double base, double height)`: records that implement `Shape`.
- `ShapeCalculator.area(Shape)`: returns the area of the shape.
- `ShapeCalculator.describe(Object)`: returns text describing any object, including `null`.

Because `Shape` is sealed, the compiler knows which subtypes exist. That is what lets `area()` be a `switch` without `default`.

**What you will do, step by step**

1. **Compute the area (TODO-00).** Write `area()` as an exhaustive `switch` over `Shape`, with no `default`. The circle is `PI * radius^2`, the rectangle is `width * height` and the triangle is `0.5 * base * height`.
2. **Handle `null` (TODO-01).** In `describe()`, add an explicit `case null` that returns `"nothing to describe"`.
3. **Deconstruct the circle (TODO-02).** Use a record pattern on `Circle` to extract the radius and return `"circle with radius " + radius`.
4. **Use a guarded pattern (TODO-03).** For `String`, use `when`: if the length is exactly 1, return `"short string: " + s`; otherwise `"string: " + s`.
5. **Close with the fallback (TODO-04).** For any other object, return `"unrecognized: " + obj`. Case order matters, because the compiler rejects a pattern already covered by an earlier one.

**How you know you are done**

`mvn test` is all green. A good sign of understanding: you can explain why `area()` does not need a `default` and what the compiler would say if you removed the `case Triangle`.

**Optional challenges**

- **BONUS-00:** add the `Rectangle` and `Triangle` cases to `describe()`, using record patterns to include the dimensions in the output (for example, `"rectangle 3.0x4.0"`).

**Prerequisites:** basic `instanceof` and `switch`, records and sealed interfaces. The project uses Java 21 and Maven.

**How to run it:** clone the repository, go into `java-concepts/pattern-matching` and run `mvn test` (from the root: `mvn -pl java-concepts/pattern-matching test`). The methods start out throwing `UnsupportedOperationException("Not implemented yet.")` and the `TODO-NN` comments explain each step, so the red tests are your checklist.

## Documentation Links

- [Pattern Matching — Java SE 26 Language Guide](https://docs.oracle.com/en/java/javase/26/language/pattern-matching.html) — doc
