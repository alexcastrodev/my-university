---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

`javac` turns your code into a `.class` file, and it is this file that the JVM reads. I compiled this class with Java 25 and looked at the first bytes:

```java
public class Hello {
    static final int LIMIT = 100;
    private String name = "Ana";
    int add(int a, int b) { return a + b; }
    void greet() { System.out.println("Hi, " + name); }
}
```

```text
ca fe ba be 00 00 00 45
```

| Bytes | Means |
|---|---|
| `ca fe ba be` | "I am a class file". It is always this |
| `00 00` | Minor version |
| `00 45` | Major version: 45 in hexadecimal is 69, which is **Java 25** |

This lesson shows what comes after this, and what it is useful for in everyday life.

## Use Cases

- Solving an `UnsupportedClassVersionError`.
- Discovering for which version of Java a library was compiled.
- Seeing what the compiler did with your code.

## Deep Dive

I ran everything with Java 25.

### The version, and the most common error

| Java | Version in the file |
|---|---|
| 8 | 52 |
| 17 | 61 |
| 21 | 65 |
| 25 | 69 |

The rule: Java number + 44. When a file is newer than the JVM that reads it:

```text
UnsupportedClassVersionError: By has been compiled by a more recent version of the Java Runtime
(class file version 70.0), this version of the Java Runtime only recognizes class file versions up to 69.0
```

Subtract 44 from each number: the file is from Java 26, and the machine has Java 25. Either update the Java of the machine, or compile with `--release 25`. The opposite works: Java 25 runs files from Java 8.

If the file is damaged, the error is another: `ClassFormatError: Truncated class file`.

### Looking inside

```bash
javap -p -c Hello      # methods and instructions
javap -v Hello         # everything, with the version and the constants
```

This is what became of `add`:

```text
int add(int, int);
     0: iload_1      // puts a on the stack
     1: iload_2      // puts b on the stack
     2: iadd         // adds the two
     3: ireturn      // returns the result
```

### The table of constants

The instructions do not contain names or texts. They contain numbers, which point to a table:

```text
#7 = String    #8       // Ana
#8 = Utf8      Ana
#9 = Fieldref  #10.#11  // Hello.name:Ljava/lang/String;
```

This small class has 56 entries. Each name appears only once, even if it is used 100 times.

### What else there is

| Part | Example |
|---|---|
| Access | `public`, `final`, `abstract` |
| Class above and interfaces | `java/lang/Object` |
| Fields | `name`, with type `Ljava/lang/String;` |
| Methods | `add`, with type `(II)I` |

The types are abbreviated: `I` is `int`, `J` is `long`, `Z` is `boolean`, `V` is `void`, `[I` is `int[]`, and `L...;` is an object. So `(II)I` is "receives two `int` and returns an `int`". You see this in error messages such as `NoSuchMethodError`.

## Trade-offs

- **`--release` or `-source` and `-target`**: use `--release`. It also prevents using methods that did not exist in that version.
- **The version of the library also counts**: a jar compiled for Java 25 forces everybody who uses it to have Java 25.
- **The file is not a secret**: with `javap` or a decompiler, anyone reads your code and your texts. Never put passwords in it.

## Lab

In this lab you get a tiny class (`Counter`) and two tools whose bodies are still **unimplemented**. Your job is to make the tests pass by reading, byte by byte, the `.class` file that `javac` produced and by asking reflection which access flags the compiler wrote. The core idea is to feel that a `.class` file is not magic: it is a rigid binary layout (magic number, version, constant pool, flags, fields, methods) in which even the difference between an instance field and a static field is just one bit (`ACC_STATIC`).

**The scenario**

`Counter` has an instance field (`value`, one per object) and a static one (`valueInstance`, one per class). You will confirm in the bytes and in the flags what that means.

- `Counter.java`: the class with `value`, `valueInstance` and a constructor that assigns both. A comment says `value` carries `ACC_PUBLIC`, but the declaration does not ask for it yet.
- `ClassFileReader.java`: reads the raw bytes of `Counter.class` (the same bytes `javap` parses). It has `readMagicNumber`, `readMajorVersion` and, optionally, `readConstantPoolCount`.
- `FieldFlags.java`: `isPublic` and `isStatic`, which decode a field's flags through reflection.
- The tests (`ClassFileReaderTest`, `FieldFlagsTest`, `CounterTest`) open `Counter.class` with `getResourceAsStream` and check the result.

**What you will do, step by step**

1. **Fix the declaration (TODO-00).** In `Counter.java`, add the modifier that gives `value` the `ACC_PUBLIC` flag promised by the comment. This is what `FieldFlagsTest` expects.
2. **Read the magic number (TODO-01).** In `ClassFileReader.readMagicNumber`, wrap the `InputStream` in a `DataInputStream` and read the first 4 bytes as an `int` (`readInt()`). Every `.class` starts with `0xCAFEBABE`.
3. **Read the major version (TODO-02).** In `readMajorVersion`, skip the magic number (4 bytes) and the minor version (2 bytes), then read the major version. Both version fields are unsigned, so use `readUnsignedShort()`. The test expects 65, the Java 21 version number.
4. **Decode the flags (TODO-03 and TODO-04).** In `FieldFlags`, look up the `Field` by name and use `getModifiers()` together with `Modifier` to answer `isPublic` and `isStatic`. These are the same bits as the `access_flags` stored in the file.

**How you know you are done**

`mvn test` passes. Compile the lab and run `javap -v -p` on `target/classes/Counter.class` (the exact command is in the README): you should find the magic number and version at the top, the `flags:` of `value` and `valueInstance` in the `Fields:` section matching what `FieldFlagsTest` asserts, and the constant pool starting at `#1`, not `#0`.

**Optional challenges**

- **TODO-05:** implement `readConstantPoolCount()`: skip 8 bytes (magic, minor and major) and read the `constant_pool_count`. Compare it with the `#1`-based indexing you saw in `javap`.

**Prerequisites:** basic Java syntax, `InputStream` and `DataInputStream`, reflection basics (`Class`, `Field`, `Modifier`).

**How to run it:** clone the repository, go into `jvm-concepts/class-file-structure` and run `mvn test` (or, from the root, `mvn -pl jvm-concepts/class-file-structure test`). The methods start out throwing `UnsupportedOperationException("Not implemented yet.")` and the red tests show what is left.

## Documentation Links

- [The class File Format — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-4.html) — doc
- [4.3. Descriptors and Signatures — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-4.html#jvms-4.3) — doc
- [javap — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javap.html) — doc
- [ClassFormatError — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ClassFormatError.html) — doc
- [UnsupportedClassVersionError — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/UnsupportedClassVersionError.html) — doc
