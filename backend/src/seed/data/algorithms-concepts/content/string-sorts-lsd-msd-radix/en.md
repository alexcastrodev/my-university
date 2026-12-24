---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You need to sort 1 million short codes, such as license plates. `Arrays.sort` compares pairs of texts. There is another way: put them in piles by letter, **without comparing** any text with another.

Measured in Java 25, with 1 million random texts:

| Size of each text | `Arrays.sort` | Letter by letter |
|---|---|---|
| 7 letters | 327 ms | **172 ms** |
| 20 letters | **300 ms** | 593 ms |

It wins with short codes, and loses with long ones. This lesson shows how it works, and why this happens.

## Use Cases

- Plates, postal codes, account numbers, and other codes of a fixed size.
- Whole numbers, seen as a sequence of bytes.
- Building indexes of large texts.

## Deep Dive

### From the last letter to the first

It seems backwards, but start at the **end**. Sort by the last letter, then by the one before it, up to the first. It is called LSD (least significant digit first):

| Start | By the 3rd | By the 2nd | By the 1st |
|---|---|---|---|
| `4PG` | `1IC` | `3CI` | `1IC` |
| `2IY` | `2IC` | `1IC` | `2IC` |
| `3CI` | `4PG` | `2IC` | `2IY` |
| `1IC` | `3CI` | `2IY` | `3CI` |
| `2IC` | `2IY` | `4JZ` | `4JZ` |
| `4JZ` | `4JZ` | `4PG` | `4PG` |

At the end, everything is in order.

### Why it works

The secret is that each pass is **stable**: if two texts have the same letter, they stay in the order they were in.

Look at `2IC` and `2IY` in the last pass. The two begin with `2`, so the pass does not change the order between them. And that order was already right, because of the previous passes. If the sort were not stable, each pass would ruin the previous one.

### Counting instead of comparing

To sort by one letter:

1. Count how many texts have each letter.
2. Add up the counts, to know where each group starts.
3. Copy each text to the next free position of its group.

```java
static void sort(String[] a, int length) {         // every text has the same length, in ASCII
    var out = new String[a.length];
    for (int pos = length - 1; pos >= 0; pos--) {   // from the last letter to the first
        int[] start = new int[129];
        for (String s : a) start[s.charAt(pos) + 1]++;
        for (int c = 0; c < 128; c++) start[c + 1] += start[c];
        for (String s : a) out[start[s.charAt(pos)]++] = s;
        System.arraycopy(out, 0, a, 0, a.length);
    }
}
```

This code accepts only ASCII characters, and texts of the same size.

### Why it loses with 20 letters

It makes one pass per letter, always. For 20 letters, there are 20 passes over all the data.

`Arrays.sort` compares two texts only up to the first different letter. In random texts, this happens in the first few. It almost never looks at the rest.

### From the first to the last

The other way is MSD (most significant digit first): separate by the first letter, and then sort each group by the second. It accepts texts of different sizes, and stops when the group has only one.

But small groups are a problem: preparing 128 counters to sort 3 texts is a waste. Real versions change to [insertion sort](elementary-sorts-selection-insertion-shellsort) in small groups.

## Trade-offs

- **Start with `Arrays.sort`**: it accepts any text and any order. Change only if you measured that this sort is a problem.
- **Memory**: it needs a second array.
- **Real alphabets**: with accents and other alphabets, there are thousands of possible characters, and the counters grow.
- **The order of people**: for names in Portuguese, use `Collator`. The order by character code puts `É` after `Z`.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 5.1 "String Sorts", pp. 702-725 — book
- [Princeton Algorithms, 4th Ed. — Radix Sorts (companion site)](https://algs4.cs.princeton.edu/51radix/) — doc
- [String#compareTo — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/String.html#compareTo(java.lang.String)) — doc
