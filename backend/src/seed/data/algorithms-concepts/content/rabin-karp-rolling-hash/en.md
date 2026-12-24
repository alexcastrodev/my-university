---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You want to know which parts of a text were **copied** from another part. There are 861 thousand pieces of 50 letters. Comparing each one with all the others would be 370 billion comparisons.

With a hash of each piece, it took **111 ms** in Java 25, and found 15,712 places that repeat an earlier piece.

The secret is not to calculate each hash from zero. The piece that starts at position 101 is almost equal to the one at position 100: one letter leaves, and another enters. The **rolling hash** makes this adjustment in constant time.

This lesson shows how it is done, and why it always needs a confirmation.

## Use Cases

- Detecting copied passages in texts or in code.
- Synchronizing files, sending only what changed, as `rsync` does.
- Dividing a backup into pieces that do not depend on the position.

## Deep Dive

### A number for each piece

Treat the text as a number. As in the decimal system, 472 is 4 × 100 + 7 × 10 + 2. To go from `472` to `725` in the sequence `4725`:

1. Remove the 4: 472 - 400 = 72.
2. Multiply by 10: 720.
3. Add the 5: **725**.

There are three operations, for a piece of any size. With letters, exchange the 10 for another base, and keep only the remainder of the division by a large prime, so that the number does not grow.

### The code

```java
static final long MOD = (1L << 31) - 1;            // a large prime number

static int indexOf(String text, String word, long base) {   // base: a random number
    int n = text.length(), m = word.length();
    if (m == 0) return 0;
    if (m > n) return -1;
    long goal = 0, window = 0, first = 1;
    for (int i = 0; i < m; i++) {
        goal = (goal * base + word.charAt(i)) % MOD;
        window = (window * base + text.charAt(i)) % MOD;
        if (i > 0) first = first * base % MOD;     // the weight of the first letter
    }
    for (int i = 0; ; i++) {
        if (window == goal && text.startsWith(word, i)) return i;    // confirm
        if (i + m == n) return -1;
        window = (window + MOD - first * text.charAt(i) % MOD) % MOD;    // the first one leaves
        window = (window * base + text.charAt(i + m)) % MOD;             // a new one enters
    }
}
```

### Two equal hashes do not guarantee anything

Different texts can have the same hash. That is why the code uses `startsWith` to **confirm**. If you remove this, one day it will say that it found something that is not there.

If the hashes are different, the texts are certainly different. That is what saves work.

### Why the base is random

If the base is fixed and known, someone can create many texts with the same hash. Each one forces a confirmation, and your system becomes slow. With a base drawn when the program starts, this cannot be prepared in advance.

### For a single word, do not use it

In the same text:

| How | Time |
|---|---|
| `indexOf` of Java | 0.11 ms |
| [Horspool](boyer-moore-substring-search) | 0.19 ms |
| [KMP](substring-search-kmp) | 0.94 ms |
| Rabin-Karp | **4.37 ms** |

There are multiplications and divisions for each letter. It is worth it when there are **many** things to search for: put the hashes of 10 thousand words of the same size in a `HashSet`, and each piece of the text is one query.

### Pieces that resist insertions

If you cut a file every 4 KB, inserting one letter at the beginning changes **all** the pieces. Backup programs cut where the rolling hash has a certain value, for example, ending in 13 zeros. This way, the cut depends on the content, and only the piece that changed is different.

## Trade-offs

- **All the words need the same size**: for different sizes, use one hash for each size, or Aho-Corasick.
- **It is not a security hash**: it is easy to create two texts with the same value. To guarantee integrity, use SHA-256.
- **Overflow**: the calculation needs `long`, with the prime below 2³¹. With `int`, the result would be wrong without warning.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 5.3 "Substring Search", Rabin-Karp fingerprint search, pp. 774-779 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 32.2 "The Rabin-Karp Algorithm", pp. 962-966 — book
- [Princeton Algorithms, 4th Ed. — Substring Search (companion site)](https://algs4.cs.princeton.edu/53substring/) — doc
- [HashSet — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/HashSet.html) — doc
