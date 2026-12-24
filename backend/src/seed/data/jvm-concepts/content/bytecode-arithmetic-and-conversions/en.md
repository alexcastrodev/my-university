---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Calculations in Java can give a wrong result **without any error**. This lesson shows the most common cases, with the real result of each one, and looks at the bytecode to understand why they happen.

## Use Cases

- Discover why a duration in milliseconds became negative.
- Calculate with money without losing cents.
- Convert between types knowing what is lost.

## Deep Dive

I ran everything with JDK 25.

### An `int` that does not fit

30 days in milliseconds:

```java
long wrong = 30 * 24 * 60 * 60 * 1000;    // -1702967296
long right = 30L * 24 * 60 * 60 * 1000;   //  2592000000
```

The variable is `long`, but the calculation was done with `int`, and only the final result was converted. The bytecode shows it: `imul` multiplies `int`, `lmul` multiplies `long`. The compiler chooses by the **operands**, not by the variable that receives the result.

It is enough for the first number to be `long`. When an error is better than a wrong number, use `Math.addExact` and `Math.multiplyExact`, which throw `integer overflow`.

### Division and remainder

| Expression | Result | Attention |
|---|---|---|
| `7 / 2` | `3` | two `int` give an `int` |
| `7 / 2.0` | `3.5` | |
| `-7 % 2` | `-1` | `x % 2 == 1` fails for negatives |
| `Math.floorMod(-7, 2)` | `1` | use for indexes and hashes |
| `1 / 0` | throws `ArithmeticException` | |
| `1 / 0.0` | `Infinity` | with `double`, there is no error |

### `double` is an approximation

| Expression | Result |
|---|---|
| `0.1 + 0.2` | `0.30000000000000004` |
| adding `0.1` ten times | `0.9999999999999999` |
| `Double.NaN == Double.NaN` | `false`; use `Double.isNaN` |

For money, use whole cents in a `long`, or `BigDecimal` created from a **text**. `new BigDecimal(0.1)` already starts wrong: `0.1000000000000000055...`.

### Conversions that lose data

| Conversion | Result |
|---|---|
| `(byte) 200` | `-56`; recover with `b & 0xff` |
| `(int) 3e9` | `2147483647`, the maximum |
| `(int) Double.NaN` | `0` |
| `(int) 2.9` | `2`: it cuts, and does not round |
| `9007199254740993L` to `double` and back | `...992`: it changed without a cast |

The last one happens with ids in JSON: JavaScript only has `double`. Send large ids as text.

### The hidden cast in `+=`

```java
int x = 10;
x += 1.9;        // 11: the decimal part was lost

short s = 1;
s += 70_000;     // 4465
```

`x = x + 1.9` does not compile. `x += 1.9` compiles, because it includes a cast. The compiler of JDK 20 or later warns with `-Xlint:lossy-conversions`.

### How to look at the bytecode

```bash
javap -c -p Prices.class
```

The first letter is the type: `i` for `int`, `l` for `long`, `f`, `d`. `i2d` and `i2b` are conversions. There are no additions for `byte` and `short`: everything becomes `int`. This is why `byte + byte` gives an `int`.

## Trade-offs

- **Do not use `BigDecimal` for everything.** For measurements and statistics, `double` is correct and much faster.
- **`Math.abs(Integer.MIN_VALUE)` continues negative.** For an index from a hash, use `Math.floorMod`.
- **`long` also has an end,** but 9 quintillions are enough for cents and milliseconds.

## Documentation Links

- [Chapter 6: The Java Virtual Machine Instruction Set — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-6.html) — doc
- [javap — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javap.html) — doc
- [Mastering the Java Virtual Machine — Chapter 3 source code (Packt Publishing)](https://github.com/PacktPublishing/Mastering-the-Java-Virtual-Machine/tree/main/chapter-03) — doc
