---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have 2,000 tests, and they take hours. What is the **smallest group** that still passes through all the lines of the code?

It is the **set cover**. It is one of the [hard problems](p-vs-np-and-reducibility), but a simple rule goes far: always choose the option that covers the most things **still missing**. Measured in Java 25:

| Case | Rule | Best |
|---|---|---|
| Random, 30 things and 15 options (average of 100) | 5.29 | 4.96 |
| Built to go wrong, 14 things | 3 | 2 |
| Built to go wrong, 126 things | 6 | 2 |
| Built to go wrong, 2,046 things | **10** | 2 |

This lesson shows the rule, how bad it can be, and another technique, which starts from an easier problem.

## Use Cases

- Choosing the tests that run at each commit.
- Where to install antennas, depots, or CDN points.
- The smallest group of people that has all the skills of a project.

## Deep Dive

### The rule

```java
static List<Integer> setCover(List<BitSet> options, int size) {
    var missing = new BitSet();
    missing.set(0, size);
    var chosen = new ArrayList<Integer>();
    while (!missing.isEmpty()) {
        int best = -1, most = 0;
        for (int i = 0; i < options.size(); i++) {
            var gain = (BitSet) options.get(i).clone();
            gain.and(missing);
            if (gain.cardinality() > most) { most = gain.cardinality(); best = i; }
        }
        if (best == -1) throw new IllegalArgumentException("impossible to cover everything");
        chosen.add(best);
        missing.andNot(options.get(best));
    }
    return chosen;
}
```

What matters is the **gain**, not the size. An option with 100 things that you already have is worth zero.

### Why it can go wrong

In the bad case, two options, side by side, cover everything. But there is a third that covers a little **more** than each of them, taking half from each one. The rule takes this one. And then there is another, which covers a little more than half of the rest. And so on.

Each time the size doubles, it uses one more.

### The limit

There is a proof that it never uses more than about **ln n** times the best, where n is the number of things. For 2,046 things, it is about 8 times.

And, unless P = NP, no fast algorithm guarantees something much better than this. The simple rule is, in theory, almost the best possible.

### If options have a price

Choose the lowest **price per new thing**. An option that costs 10 and covers 5 (2 each) wins over one that costs 9 and covers 3 (3 each). The guarantee is the same.

### Another way: solve an easier one, and round

Some problems become easy if you accept **pieces**. "Use 0.5 of this camera" makes no sense, but [linear programming](linear-programming-formulation-and-duality) solves this quickly.

For the [vertex cover](approximation-algorithms-vertex-cover), with cameras of different prices:

1. Each camera receives a number between 0 and 1. In each corridor, the two ends need to add up to at least 1.
2. Find the cheapest values with linear programming.
3. **Round**: whoever has 0.5 or more becomes 1. The others, 0.

Every corridor has a camera: if two numbers add up to 1, one of them is at least 0.5. And the price at most doubles, because nobody went up more than from 0.5 to 1.

As the solution with pieces is never more expensive than the real one, the result costs at most **twice the best**. And here different prices are not a problem.

## Trade-offs

- **The average is good, the worst case is rare**: in random data, the rule was 7% above the best.
- **At the end, try to remove**: go through the chosen ones, and take out those that became unnecessary. It is cheap, and sometimes helps.
- **Large data**: do not recalculate everything at each step. The gain of an option never goes up, so keep them in a [heap](binary-heaps-and-heapsort) and update only the first.
- **To have the best, use a solver**: with hundreds of options, integer programming often solves it in seconds. I did not measure this here.
- **Fewer tests, less safety**: covering a line is not the same as testing it. Run the complete set at some point.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 35 "Approximation Algorithms", Section 35.3 "The set-covering problem" and Section 35.4 "Randomization and linear programming", pp. 1115-1124](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
