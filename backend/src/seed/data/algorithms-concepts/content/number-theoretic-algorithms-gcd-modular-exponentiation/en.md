---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Calculate 7 to the power of 1 billion, and keep the remainder of the division by a large prime. Measured in Java 25:

| How | Time |
|---|---|
| 1 billion multiplications | 3,733 ms |
| By squaring | **0.0002 ms** |

The second does 43 multiplications, and gives the same result. Without this trick, RSA would not exist: there, the exponent has more than **600 digits**.

This lesson shows two very old ideas that are used every day: the greatest common divisor and fast exponentiation.

## Use Cases

- Encryption and digital signatures: RSA, Diffie-Hellman.
- Reducing fractions, and proportions such as 1920 × 1080 to 16 × 9.
- Finding when two events that repeat happen together.

## Deep Dive

### Greatest common divisor

What is the largest number that divides 1071 and 462? Euclid, more than 2,000 years ago, noticed: if a number divides both, it also divides the **remainder** of one by the other. So exchange the largest for the remainder:

| a | b | Remainder |
|---|---|---|
| 1071 | 462 | 147 |
| 462 | 147 | 21 |
| 147 | 21 | 0 |

When the remainder reaches 0, the answer is the last divisor: **21**.

With two numbers close to 1 billion, trying all the divisors took 531 ms. Euclid needed 16 steps. The worst case for numbers that fit in a `long` was 90 steps, with two neighbors of the Fibonacci sequence.

### Exponentiation by squaring

To calculate 7¹³, you do not need 12 multiplications. Calculate 7², 7⁴ and 7⁸, always squaring the previous one. As 13 = 8 + 4 + 1:

`7¹³ = 7⁸ × 7⁴ × 7¹`

The binary number of 13 is `1101`. Each `1` says which power is used.

```java
static long gcd(long a, long b) { return b == 0 ? a : gcd(b, a % b); }

static long power(long base, long exponent, long mod) {    // mod up to about 3 billion
    long result = 1 % mod;
    base %= mod;
    while (exponent > 0) {
        if ((exponent & 1) == 1) result = result * base % mod;    // this bit is on
        base = base * base % mod;                                 // square
        exponent >>= 1;
    }
    return result;
}
```

Doubling the exponent adds only one step.

### Always take the remainder

The number 7 to the power of 1 billion has 845 million digits. But, if you only want the remainder at the end, you can take it at **each** multiplication. The result is the same, and the numbers stay small.

Pay attention to the limit: `result * base` needs to fit in a `long`. With a `mod` of up to about 3 billion, it does. With larger ones, it overflows **without warning**. Use `BigInteger.modPow`.

### Where RSA uses this

With a 2,048-bit key, using `BigInteger`:

| Operation | Exponent | Time |
|---|---|---|
| Encrypt | 65,537 | 0.027 ms |
| Decrypt | 2,045 bits | 1.91 ms |

Both are the `power` of this lesson, with large numbers. Decrypting is about 70 times slower because the exponent is enormous. That is why a server suffers more than the client when opening a connection with RSA.

The security comes from the opposite direction: for whoever does not have the key, it is necessary to factor a number of 617 digits, and nobody knows how to do this quickly on a common computer.

## Trade-offs

- **Do not write your own encryption**: the code above takes different times for different keys, and this alone can reveal the key. Use `Cipher` and `Signature` of Java.
- **Negative numbers**: in Java, `-7 % 3` is `-1`. Use `Math.floorMod`, which gives 2.
- **Least common multiple**: it is `a / gcd(a, b) * b`. Divide first, to avoid overflow.
- **Dividing with remainders does not work directly**: you need the modular inverse. In Java, it is `BigInteger.modInverse`.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4th Edition (MIT Press, 2022) — Chapter 31 "Number-Theoretic Algorithms", Sections 31.2 "Greatest common divisor", 31.3 "Modular arithmetic", and the repeated-squaring portion of 31.6 "Powers of an element", pp. 911-924, 932-936 — book
- [Java Platform SE — `BigInteger.modPow(BigInteger, BigInteger)`](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/math/BigInteger.html#modPow(java.math.BigInteger,java.math.BigInteger)) — doc
