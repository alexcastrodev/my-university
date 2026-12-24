---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Searching for a word in a text seems simple: try each position, and compare letter by letter. Almost always, the first letter is already different, and it moves on.

But there is a bad case. Search for one thousand `a` followed by `b`, in a text with 1 million `a` and a `b` at the end. In Java 25:

| How | Bad case | Common text, 861 thousand letters |
|---|---|---|
| Trying each position | 1 billion comparisons, 994 ms | 905 thousand comparisons |
| `indexOf` of Java | 299 ms | **0.18 ms** |
| KMP | **1.5 ms** | 0.80 ms |

**KMP**, by Knuth, Morris and Pratt, never goes back in the text. It guarantees the time, but in common text the `indexOf` wins. This lesson shows the idea, and when this guarantee matters.

## Use Cases

- Searching in data that arrives little by little and cannot be read again.
- Texts with much repetition, such as DNA or binary data.
- When the text and the word come from someone who may want to slow your system down.

## Deep Dive

### What you already know after a mistake

Search for `ababaca`. You matched `ababa`, and the next letter is wrong. The simple way moves one position and starts again.

But you already **know** what the last five letters of the text are: `ababa`. The end of it, `aba`, is equal to the beginning of the word. So you can continue as if you had already matched 3 letters. There is no need to look at them again.

### The table

For each position of the word: if I matched up to here, what is the longest beginning of the word that is also the end of what I matched?

| Letter | a | b | a | b | a | c | a |
|---|---|---|---|---|---|---|---|
| Keep | 0 | 0 | 1 | 2 | **3** | 0 | 1 |

It depends only on the word, and is calculated once.

### The code

```java
static int[] fallback(String word) {               // how much still matches after a mistake
    int[] keep = new int[word.length()];
    for (int i = 1, k = 0; i < word.length(); i++) {
        while (k > 0 && word.charAt(i) != word.charAt(k)) k = keep[k - 1];
        if (word.charAt(i) == word.charAt(k)) k++;
        keep[i] = k;
    }
    return keep;
}

static int indexOf(String text, String word) {
    if (word.isEmpty()) return 0;
    int[] keep = fallback(word);
    for (int i = 0, k = 0; i < text.length(); i++) {   // i never goes back
        while (k > 0 && text.charAt(i) != word.charAt(k)) k = keep[k - 1];
        if (text.charAt(i) == word.charAt(k)) k++;
        if (k == word.length()) return i - k + 1;
    }
    return -1;
}
```

The `fallback` method is almost the same as the search: it is the word being searched for inside itself.

### Why it is fast

`i` only goes forward. And `k`? It goes up at most 1 per letter, so it cannot go down more times than it went up. In total, there are at most 2 steps for each letter of the text.

### Why indexOf wins in common text

In the common text, it almost never matches more than one or two letters, so there is nothing to take advantage of. And the JVM replaces `indexOf` with processor instructions that compare many letters at once.

That is why Java does not use KMP. The bad case exists, but it is rare in texts written by people.

## Trade-offs

- **Use `indexOf`**: change only with a reason. The bad case above is a reason, if other people choose the data.
- **Many words**: running KMP for each one is slow. Aho-Corasick does the same with all of them at once, on a [trie](tries-and-prefix-search).
- **Large words**: [Boyer-Moore](boyer-moore-substring-search) skips pieces of the text, and looks at far fewer letters.
- **All the occurrences**: after finding one, continue with `k = keep[k - 1]`. It also finds the ones that overlap.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 5.3 "Substring Search", pp. 758-786 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 32 "String Matching", pp. 957-1002 — book
- [Princeton Algorithms, 4th Ed. — Substring Search (companion site)](https://algs4.cs.princeton.edu/53substring/) — doc
- [String — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/String.html) — doc
