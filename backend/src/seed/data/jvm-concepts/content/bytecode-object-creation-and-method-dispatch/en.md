---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When you write `x.describe()`, which method runs? The one of the type of the variable or the one of the real object? The answer changes for methods, fields, `static` and overloads. This lesson shows each case and an error that appears when a constructor calls a method.

## Use Cases

- Discover why a `final` field is `null` in a constructor.
- Understand why a field or a `static` method "ignored" the subclass.
- Read the output of `javap`.

## Deep Dive

I ran everything with JDK 25.

### `new` is made in two steps

```
new           Child          // reserves the memory, with everything at zero
dup
invokespecial Child."<init>" // runs the constructor
```

Between the two steps, the object exists, but the fields are worth `null`, `0` and `false`.

### The trap of the constructor

```java
class Parent {
  String name = "parent";

  Parent() {
    System.out.println(describe());
  }

  String describe() {
    return "parent";
  }
}

class Child extends Parent {
  String name = "child";
  final List<String> items = new ArrayList<>();
  int size = 5;

  @Override
  String describe() {
    return "items=" + items + " size=" + size;
  }
}
```

`new Child()` printed:

```
items=null size=0
```

The constructor of `Parent` runs **before** the fields of `Child` receive their values. But the method called is already that of `Child`. Even `final` appears as `null`.

The rule: in a constructor, only call methods that are `private`, `static` or `final`.

### Who chooses the method

With `Parent x = new Child()`:

| What you use | Who decides | Result |
|---|---|---|
| normal method, `x.describe()` | the real **object** | that of `Child` |
| field, `x.name` | the type of the **variable** | `"parent"` |
| `static` method, `x.create()` | the type of the **variable** | that of `Parent` |
| `private` method | the class where the call is written | does not see `Child` |

This is why fields must be `private`: with a method, the subclass can change the answer.

### Overload is decided at compile time

```java
static String type(Object o) { return "Object"; }
static String type(String s) { return "String"; }

Object value = "text";
type(value);   // "Object"
```

The object is a `String`, but the compiler only sees the variable, which is `Object`. Give different names to methods that do different things.

### The instructions

| Instruction | Used for |
|---|---|
| `invokevirtual` | normal method of a class |
| `invokeinterface` | method of an interface |
| `invokestatic` | `static` |
| `invokespecial` | constructor and `super.method()` |
| `invokedynamic` | lambda, `String::length` and text with `+` |

### An array verifies when storing

```java
Object[] values = new String[1];
values[0] = 1;   // ArrayStoreException: java.lang.Integer
```

It compiles and fails when running. With `List<Object> values = new ArrayList<String>()`, the error appears at compile time. It is one more reason to prefer lists.

## Trade-offs

- **Do not avoid normal methods for performance.** The JIT removes almost all the cost (see `jit-tiered-compilation`).
- **`@Override` always.** Without it, an error in the name creates a new method, and nobody warns.
- **Prefer composition.** Most of these traps only exist with inheritance.

## Documentation Links

- [Chapter 6: The Java Virtual Machine Instruction Set — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-6.html) — doc
- [javap — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javap.html) — doc
- [Mastering the Java Virtual Machine — Chapter 3 source code (Packt Publishing)](https://github.com/PacktPublishing/Mastering-the-Java-Virtual-Machine/tree/main/chapter-03) — doc
