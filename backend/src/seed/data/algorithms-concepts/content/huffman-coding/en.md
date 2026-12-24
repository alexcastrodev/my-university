---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In a common text file, each letter takes 8 bits. The `e`, which appears all the time, takes the same as the `z`. It is a waste.

**Huffman** coding gives short codes to common letters, and long codes to rare ones. I used it on the English text of the algorithm lessons on this site, in Java 25:

| Content | Size |
|---|---|
| Original text | 861 KB |
| With Huffman | **538 KB** (63%) |
| With `Deflater`, the method of zip | 298 KB (35%) |

The space received the code `111`, with 3 bits. The `e`, `1100`. And the `z`, `1010100110`, with 10.

This lesson shows how to build these codes, and what zip does beyond this.

## Use Cases

- It is a part of the formats ZIP, gzip, PNG and JPEG.
- HTTP/2 uses a fixed Huffman table to reduce headers.

## Deep Dive

### Codes without separation

If `a` is `0` and `b` is `01`, what is `01`? It could be `b`, or `a` followed by something else. The rule that avoids this: **no code is the beginning of another**. Then you can write everything together, without separators.

It is easy to guarantee this with a tree. Each letter stays at the end of a branch. Left is `0`, right is `1`. As no letter is in the middle of the path to another, no code starts another.

### Join the two rarest

1. Count how many times each letter appears.
2. Take the two rarest, and join them in a new node, with the sum.
3. Put the node back, and repeat until there is only one.

The rare ones are joined first, and stay at the bottom, with long codes.

For `abracadabra`: a appears 5 times, b 2, r 2, c 1 and d 1.

```mermaid
graph TD
  R["11"] -->|0| A["a: 5"]
  R -->|1| N1["6"]
  N1 -->|0| B["b: 2"]
  N1 -->|1| N2["4"]
  N2 -->|0| RR["r: 2"]
  N2 -->|1| N3["2"]
  N3 -->|0| C["c: 1"]
  N3 -->|1| D["d: 1"]
```

The codes: a `0`, b `10`, r `110`, c `1110`, d `1111`. The word takes **23 bits**, instead of 88.

### The code

```java
sealed interface Node { long count(); }
record Leaf(char letter, long count) implements Node {}
record Pair(Node left, Node right, long count) implements Node {}

static Map<Character, String> codes(String text) {
    var counts = new TreeMap<Character, Long>();
    for (char c : text.toCharArray()) counts.merge(c, 1L, Long::sum);

    var queue = new PriorityQueue<Node>(Comparator.comparingLong(Node::count));
    counts.forEach((letter, count) -> queue.add(new Leaf(letter, count)));
    while (queue.size() > 1) {                     // join the two rarest
        Node a = queue.remove(), b = queue.remove();
        queue.add(new Pair(a, b, a.count() + b.count()));
    }
    var codes = new TreeMap<Character, String>();
    if (!queue.isEmpty()) walk(queue.remove(), "", codes);
    return codes;
}

static void walk(Node node, String path, Map<Character, String> codes) {
    switch (node) {
        case Leaf leaf -> codes.put(leaf.letter(), path.isEmpty() ? "0" : path);
        case Pair pair -> { walk(pair.left(), path + "0", codes); walk(pair.right(), path + "1", codes); }
    }
}
```

The [heap](binary-heaps-and-heapsort) says which are the two rarest. If the text has only one different letter, its code would be empty, so the program uses `0`.

### Why it is the best

It is a [greedy](greedy-algorithms-activity-selection) algorithm that can be proved. In a best tree, the two rarest letters can be at the bottom, side by side: if a more common one were there, exchanging them would not make the text longer. So joining them first does no harm.

No other code that gives a fixed code to each letter makes the text smaller.

### What zip does beyond this

Huffman looks at each letter alone. It does not see that the word `algorithm` appears 658 times. The `Deflater` first exchanges repetitions for "copy 9 letters from 200 positions back", and **then** uses Huffman. That is where the 35% comes from.

### What does not compress

One million random bytes, after Huffman, still had one million. If all appear the same number of times, there is no common letter to benefit. The same happens with files that are already compressed, such as JPEG and MP4.

## Trade-offs

- **The table goes along**: whoever reads needs the codes. In small texts, it can take more than what you saved. The sizes above do not count it.
- **Two passes**: one to count, another to write. For continuous data, use a fixed table or blocks.
- **Whole bits**: a letter that appears 99% of the time would deserve less than 1 bit. Arithmetic coding and ANS, used by Zstandard, can do this.
- **Do not write your own**: use `java.util.zip`, or a library with Zstandard. This lesson is for understanding what they do.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 15.3 "Huffman codes", pp. 431-439](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
- [Robert Sedgewick, Kevin Wayne — Algorithms, 4th Edition, Section 5.5 "Data Compression" (Huffman coding), pp. 826-839](https://algs4.cs.princeton.edu/55compression/) — doc
- [java.util.zip.Deflater — Java's DEFLATE-based compressor, which uses Huffman coding as one of its two internal compression stages (alongside LZ77 duplicate-string elimination)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/zip/Deflater.html) — doc
