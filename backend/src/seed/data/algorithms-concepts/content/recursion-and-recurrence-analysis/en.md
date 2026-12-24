---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`fib(45)` with the definition from the book, in Java 25:

| | Calls | Time |
|---|---|---|
| Recursive | **3,672,623,805** | 3.9 s |
| A loop with two variables | | under 1 ms |

The answer is the same: 1,134,903,170. The recursive version calculates `fib(2)` 701 million times, always forgetting what it already knew.

**Recursion** is a function that solves a smaller version of the same problem and uses the answer. It is the most natural way to walk through folders, comments and trees, and a trap when the pieces repeat.

## Use Cases

- Things inside things: folders, categories, comments, JSON, HTML.
- Dividing to conquer: [mergesort](mergesort), [quicksort](quicksort).
- Trying and going back: [backtracking](backtracking).
- The first draft of a solution with [dynamic programming](dynamic-programming-fundamentals).

## Deep Dive

### Two Parts

1. **When to stop**: a case so small that the answer is ready.
2. **How to reduce**: a step that always gets closer to it.

```java
static long fib(int n) {
    if (n < 2) return n;
    return fib(n - 1) + fib(n - 2);
}

static long fibFast(int n) {
    long a = 0, b = 1;
    for (int i = 0; i < n; i++) {
        long next = a + b;
        a = b;
        b = next;
    }
    return a;
}
```

To write one, do not follow the calls in your head. **Trust** that the function already works for the smaller case, and write only your part. For a folder: "my size is my files, plus the total of each child".

```java
record Folder(String name, long bytes, List<Folder> children) {
    long total() {
        long sum = bytes;
        for (Folder child : children) sum += child.total();
        return sum;
    }
}
```

With a loop, you would need a stack of your own. Here the recursion is clearer, and each folder is visited only once.

### Where the Billions Come From

```mermaid
flowchart TB
    A["fib(4)"] --> B["fib(3)"]
    A --> C["fib(2)"]
    B --> D["fib(2)"]
    B --> E["fib(1)"]
    C --> F["fib(1)"]
    C --> G["fib(0)"]
    D --> H["fib(1)"]
    D --> I["fib(0)"]
```

`fib(2)` is there twice. Each step upwards multiplies the total by 1.6. The problem is not the recursion: it is **repeating**. Save each answer in a `Map` or an array, and the 3.6 billion become fewer than 100.

### Calculating the Cost

Ask: into how many pieces, of what size, and how much work to join?

| Shape | Cost | Example |
|---|---|---|
| 1 piece, half the size | O(log n) | binary search |
| 1 piece, one less | O(n) | going through a list |
| 2 pieces, half each, constant work | O(n) | visiting a tree |
| 2 pieces, half each, work of `n` | **O(n log n)** | mergesort |
| 2 pieces, **one less** each | **O(2ⁿ)** | Towers of Hanoi |

The last two lines look alike, and are worlds apart. Dividing in half ends in 20 levels for 1 million. Removing one ends in 1 million levels.

To see it: draw the levels. In mergesort, each level adds up to `n`, and there are `log n` levels. The *master theorem* is this same reasoning, ready for any numbers.

### The Stack Ends

Each call waiting occupies memory. In my test, with a function without variables:

| Stack of the thread | Calls until `StackOverflowError` |
|---|---|
| Default | about 45 thousand |
| 64 MB | about 2.5 million |

With variables it is much less, and the number changes from one run to another. Going through a list with recursion works in the test with 100 items and fails with 100 thousand.

Java does not turn a recursion at the end of the function into a loop, as other languages do. If the depth **grows with the data**, use a loop, or a stack of your own (`ArrayDeque`). If it grows with the logarithm, there is no risk.

And beware of data from outside: a JSON with 100 thousand `[` brings down a recursive reader. Limit the depth.

## Trade-offs

- **Recursion**: follows the shape of the data, and uses the stack.
- **Loop**: without a limit of depth, and confusing in trees.
- **Saving answers**: changes memory for time. It only helps if the pieces repeat.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 4 "Divide-and-Conquer", Sections 4.3 "The substitution method", 4.4 "The recursion-tree method", and 4.5 "The master method", pp. 90-106](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — book
- [Robert Sedgewick, Kevin Wayne — Algorithms, 4th Edition, Section 2.2 "Mergesort" (recurrence analysis of the mergesort running time)](https://algs4.cs.princeton.edu/22mergesort/) — doc
- [Fibonacci number — Wikipedia (recursive definition and the Θ(φⁿ) growth rate of naive recursive evaluation)](https://en.wikipedia.org/wiki/Fibonacci_sequence) — doc
