---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A regular expression with only `a*` eight times and a `b`, against a text with many `a` and a `c` at the end. The answer is "no". How long does it take to find out? In Java 25:

| Letters `a` in the text | `Pattern` of Java | Simulation, in this lesson |
|---|---|---|
| 20 | 14.5 ms | not measured |
| 30 | 178 ms | not measured |
| 40 | 1,334 ms | not measured |
| 50 | **6,612 ms** | 0.28 ms |
| 1 million | did not try | **116 ms** |

If a form on your site uses an expression like this, one person can occupy a processor with 50 letters. This attack is called **ReDoS**.

This lesson shows why it happens, the other way of executing an expression, and how to protect yourself.

## Use Cases

- Validating what users send.
- Rules in firewalls, routers and log filters.
- Letting the user write the expression in a search.

## Deep Dive

### Trying, and going back

`Pattern` tries one path. If it fails, it goes back to the last choice, and tries another. It is **backtracking**.

In `a*a*b`, how many letters `a` belong to the first `a*`, and how many to the second? For 50 letters, there are 1,326 ways to choose how many each one takes. All of them fail, but it has to try each one. With eight `a*`, there are almost 2 billion ways.

### All the paths at the same time

The other way does not choose. It stores **the set** of all the places of the expression where it could be. For each letter, it calculates the next set.

For `a*b` and the text `aab`:

| Letter read | Where it can be |
|---|---|
| (start) | at `a*`, or at `b` |
| `a` | at `a*`, or at `b` |
| `a` | at `a*`, or at `b` |
| `b` | at the end: **accepted** |

The set never has more places than the size of the expression. So the time is the size of the text times the size of the expression, always. It is the idea of Ken Thompson, from 1968.

### The code

A small version, with letters, `.` and `*`:

```java
static boolean matches(String pattern, String text) {   // letters, '.' and '*', the whole text
    int m = pattern.length();
    var now = new BitSet();
    add(pattern, 0, now);
    for (char c : text.toCharArray()) {
        var next = new BitSet();
        for (int s = now.nextSetBit(0); s >= 0; s = now.nextSetBit(s + 1))
            if (s < m && (pattern.charAt(s) == '.' || pattern.charAt(s) == c))
                add(pattern, star(pattern, s) ? s : s + 1, next);
        now = next;
    }
    return now.get(m);
}

static boolean star(String p, int s) { return s + 1 < p.length() && p.charAt(s + 1) == '*'; }

static void add(String p, int s, BitSet set) {
    set.set(s);
    if (star(p, s)) add(p, s + 2, set);            // "x*" may be skipped
}
```

The engines RE2 (used in Go) and `regex` of Rust work like this. In Java, there is the RE2/J library.

### What Java already avoids

The most famous examples of ReDoS are `(a+)+b` and `(a|aa)+b`. In Java 25, they took **less than 1 ms** with 32 letters. The `Pattern` remembers the positions where a repetition has already failed.

But this has limits. It did not help in the example above. And with a reference to a group:

| Expression | 28 letters | 32 letters |
|---|---|---|
| `(a+)+b` | 0.1 ms | 0.1 ms |
| `(a+)+\1b` | 2.3 s | **more than 12 s** |

The `\1` means "the same text as group 1", and the memory of failures no longer works. Do not trust only that "Java has already solved this".

### How to protect yourself

1. **Limit the size of the text** before the expression. It is the simplest and the most effective.
2. **Avoid neighboring repetitions that accept the same thing**: `a*a*`, `\s*\s*`, `.*.*`.
3. **Use possessive repetitions** when you do not need to go back: `a*+` does not give letters back.
4. **Expressions written by users**: use RE2/J. Never `Pattern`.
5. **Do you need an expression?** `startsWith`, `contains` and `split` solve a lot.

## Trade-offs

- **The simulation is safe, but has fewer features**: it has no `\1` nor, in general, look ahead and behind.
- **In simple cases, backtracking is usually faster**: that is why most languages use it.
- **Test the refusal**: the text that matches is quick. The dangerous one is the text that **almost** matches.

## Documentation Links

- [Robert Sedgewick, Kevin Wayne — Algorithms, 4th Edition, Section 5.4 "Regular Expressions", pp. 788-809](https://algs4.cs.princeton.edu/54regexp/) — doc
- [Pattern — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/regex/Pattern.html) — doc
