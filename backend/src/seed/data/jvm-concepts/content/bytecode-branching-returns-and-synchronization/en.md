---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Some behaviours of Java seem strange until you look at the instructions that the compiler generated. For example, this method throws an exception, and whoever calls it receives **2**:

```java
static int swallow() {
    try {
        throw new IllegalStateException("lost");
    } finally {
        return 2;            // the exception disappears
    }
}
```

This lesson looks at four of these cases with `javap -c`: `finally`, `==`, `switch` and `synchronized`. If you have never used `javap`, see first [what there is in a class file](class-file-structure).

## Use Cases

- Understanding an exception that disappears.
- Explaining why `==` sometimes works with texts.
- Reading a thread dump with `monitorenter`.

## Deep Dive

I ran everything with Java 25.

### `finally`: the last one to speak wins

There is no "finally" instruction. The compiler **copies** the code of the `finally` to each way out of the `try`, including the one of the exception. If this code has a `return`, the method ends there, and nobody throws the exception again.

Here the opposite happens. The answer is **1**, not 99:

```java
static int keep() {
    int x = 1;
    try {
        return x;            // the value 1 is already kept
    } finally {
        x = 99;              // changes nothing
    }
}
```

The `return x` keeps the value **before** running the `finally`.

The rule: never put `return` in a `finally`. The compiler warns, with `-Xlint:finally`.

### `==` compares the address

| Code | Instruction | For two equal texts |
|---|---|---|
| `a == b` | `if_acmpne`: is it the same address? | `false`, if one was created with `new` |
| `a.equals(b)` | `invokevirtual`: calls the method | `true` |

With `Integer` it is even more misleading:

| Comparison | Result |
|---|---|
| Two `Integer` of 127, with `==` | `true` |
| Two `Integer` of 128, with `==` | **`false`** |

Java keeps ready-made objects from -128 to 127. Outside this, each one is a new object. Always use `equals`.

### `switch`: two ways

| Values | Instruction | How it finds |
|---|---|---|
| 1, 2, 3 | `tableswitch` | Goes straight to the position |
| 1, 1000, 100000 | `lookupswitch` | Searches in a sorted list |

With texts, it does it in two steps: first `hashCode()`, then `equals()`. The second is necessary because different texts may have the same hash: `"Aa"` and `"BB"` both give 2112. And that is why `switch` with a `null` text throws `NullPointerException`: it calls a method on it.

### `synchronized`: on the method and in the block

| Form | In the bytecode |
|---|---|
| `synchronized void add()` | Only a mark, `ACC_SYNCHRONIZED`. The JVM does the rest |
| `synchronized (lock) { }` | `monitorenter` at the beginning, and **two** `monitorexit` |

Why two? One is for the normal way out, and the other for when there is an exception. That is why `synchronized` always releases the lock, and with a `ReentrantLock` you need to write the `finally` yourself.

## Trade-offs

- **Bytecode is not what runs in the end**: the JVM translates it into machine code and optimizes it a lot. Do not use it to guess what is faster: [measure](microbenchmarking-and-jmh).
- **Method or block**: on the method, the lock is the object itself, and anyone outside can use it too. With a private `lock`, only your class can.
- **Do not write code thinking of the instructions**: use this to understand, and write in the clearest way.

## Documentation Links

- [Chapter 6: The Java Virtual Machine Instruction Set — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-6.html) — doc
- [javap — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javap.html) — doc
- [Mastering the Java Virtual Machine — Chapter 3 source code (Packt Publishing)](https://github.com/PacktPublishing/Mastering-the-Java-Virtual-Machine/tree/main/chapter-03) — doc
