---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Is it possible to be sure that a sentence is **not** in a text, without reading the whole text? Yes. In a text of 861 thousand letters, in Java 25:

| Size of what is searched for | Comparisons | Part of the text |
|---|---|---|
| 3 letters | 287,463 | 33% |
| 20 letters | 67,881 | 8% |
| 56 letters | 37,463 | **4%** |

The **longer** the word, the **less** work. It seems backwards, but it has a simple reason: whoever compares from the end can jump.

This lesson shows the simplified version, by Horspool, which has only the main idea of Boyer-Moore.

## Use Cases

- Searching in editors and in large files. GNU `grep` became famous with this idea.
- Looking for a virus signature or a sequence of bytes.

## Deep Dive

### Compare from the end

Look for `banana` (6 letters). Put it at the beginning of the text, and look at the **last** letter, position 6 of the text.

If there is an `x` there, and there is no `x` in `banana`, then no position that covers this `x` works. You can jump **6** letters at once, without looking at the previous five.

### How much to jump

Look at the letter of the text under the end of the word:

- **It is not in the word**: jump the whole size.
- **It is in the word**: jump until its last occurrence is aligned, without counting the last position.

For `banana`:

| Letter in the text | Jump |
|---|---|
| `n` | 1 |
| `a` | 2 |
| `b` | 5 |
| any other | 6 |

### The code

```java
static int indexOf(String text, String word) {
    int n = text.length(), m = word.length();
    if (m == 0) return 0;
    int[] jump = new int[65536];
    Arrays.fill(jump, m);                          // the letter is not in the word: jump all of it
    for (int j = 0; j < m - 1; j++) jump[word.charAt(j)] = m - 1 - j;

    for (int i = 0; i + m <= n; i += jump[text.charAt(i + m - 1)]) {
        int j = m - 1;                             // compare from the end
        while (j >= 0 && text.charAt(i + j) == word.charAt(j)) j--;
        if (j < 0) return i;
    }
    return -1;
}
```

The table has one position for each possible `char`. For bytes, 256 is enough.

### Compared with indexOf

In the same text, with the 56-letter sentence, this version took 0.19 ms, and the `indexOf` of Java, 0.11 ms. Even looking at everything, `indexOf` wins, because it compares many letters per instruction.

So looking at fewer letters is not the same as being faster. **Measure the time**, not only the comparisons.

### The bad case

Search for `b` followed by one thousand `a`, in a text with 1 million `a`. Each time, it compares one thousand letters from the end, finds the mistake only at the `b`, and jumps just 1. It was **999,999,000** comparisons, and 360 ms.

The complete Boyer-Moore has a second table, which uses what already matched. With one more adjustment, by Galil, the time is guaranteed. The simplified version does not have this.

## Trade-offs

- **Short words**: with 2 or 3 letters, the jumps are small, and it is not worth it.
- **Few different letters**: in DNA there are only 4. Almost every letter is in the word, and the jumps are short.
- **It needs to go back**: it reads from the end to the start. For data that arrives little by little, prefer [KMP](substring-search-kmp).
- **In Java, start with `indexOf`**: this lesson is for understanding the idea, which also appears in other searches.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 5.3 "Substring Search", Boyer-Moore (mismatched-character heuristic), pp. 769-774 — book
- [Princeton Algorithms, 4th Ed. — Substring Search (companion site)](https://algs4.cs.princeton.edu/53substring/) — doc
- [String — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/String.html) — doc
