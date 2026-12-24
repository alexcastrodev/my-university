---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A Java program starts slow and becomes fast by itself. The JVM first interprets the code, and then compiles the parts that run the most. This lesson shows this happening, with numbers, and what it changes in your day to day.

## Use Cases

- Explain why the first requests after a deploy are slow.
- Avoid measuring performance in the wrong way.
- Understand why code became slower after a change that seems innocent.

## Deep Dive

I ran everything with JDK 25, on a computer with 14 cores.

### See it happening

I called a small function 100,000 times per round:

| Round | Time |
|---|---|
| 1 | 1,107 µs |
| 2 | 669 µs |
| 5 | 170 µs |
| 20 or more | 55 µs |

The same code became **20 times** faster. With the compilation turned off (`-Xint`), all the rounds took about 1,700 µs.

### The steps

1. **Interpreter:** executes the bytecode one instruction at a time. It starts immediately.
2. **C1:** compiles quickly, with few improvements, and counts how the code is used.
3. **C2:** compiles slowly, with many improvements, based on what was counted.

Only what runs a lot is compiled. The rest is not worth the cost. To see it, use `-XX:+PrintCompilation`:

```
12    8       3       Jit::price (20 bytes)
12    9       4       Jit::price (20 bytes)
12    8       3       Jit::price (20 bytes)   made not entrant: not used
```

The third column is the level: 3 is C1, 4 is C2. The last line is not an error: the version of C1 was discarded because a better one is ready.

### C2 bets, and can lose

I added the area of 1,000 shapes:

| List | Time per sum |
|---|---|
| only squares | 644 ns |
| squares, circles and triangles | 1,490 ns |
| only squares, **after** seeing the three types | 1,426 ns |

While there was only one type, C2 bet on it and put the calculation directly in the place of the call. When another type appeared, it discarded this version (`made not entrant: uncommon trap`) and made a more general one. The fast version did not return.

Do not avoid interfaces because of this. It matters only in loops that run millions of times.

### What this changes for you

- **After a deploy,** the first requests are slower. Make some calls before receiving real users, and release the traffic little by little.
- **In a container with little CPU,** the compilation competes with your code, and the slow period lasts longer.
- **When measuring,** discard the first rounds. Better: use JMH (see `microbenchmarking-and-jmh`).
- **In a command that lasts one second,** almost everything runs interpreted.

## Trade-offs

- **Do not change the compilation options without measuring.** The default is good for almost everything.
- **`-XX:TieredStopAtLevel=1`** uses only C1. It starts well and uses less memory, but heavy code does not reach the maximum speed. It can serve for short commands.
- **Small methods help.** The compiler places them inside those that call them, which allows more improvements.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 4 "Working with the JIT Compiler", pp. 89-120 — book
- [JEP 410: Remove the Experimental AOT and JIT Compiler](https://openjdk.org/jeps/410) — doc
- [GraalVM Native Image Reference](https://www.graalvm.org/latest/reference-manual/native-image/) — doc
- [Spring Boot: Ahead-of-Time Processing](https://docs.spring.io/spring-boot/reference/packaging/native-image/introducing-graalvm-native-images.html) — doc
