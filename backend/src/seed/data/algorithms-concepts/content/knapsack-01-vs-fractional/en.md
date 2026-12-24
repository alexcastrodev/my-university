---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A backpack holds 50 kg. Which items do you take, to have the highest value?

| Item | Weight | Value | Value per kilo |
|---|---|---|---|
| A | 10 | 60 | 6 |
| B | 20 | 100 | 5 |
| C | 30 | 120 | 4 |

The natural rule is to take what is worth most per kilo: A, then B. It gives **160**. But B and C give **220**.

In 10,000 random tests in Java 25, this rule missed the best answer in **47%**. Even so, if you could cut the items, as with gold dust, it would always be right.

This lesson shows why a small difference in the problem changes the algorithm.

## Use Cases

- Choosing projects with a limited budget.
- Deciding what to keep in a cache with a memory limit.
- Choosing which tasks fit in the available time.

## Deep Dive

### If you can cut

Take A whole, B whole, and 20 kg of C: 60 + 100 + 80 = **240**. The backpack is full, and each kilo carries the most valuable thing possible. There is no way to improve.

This is the **fractional** version. The [greedy](greedy-algorithms-activity-selection) rule works: sort by value per kilo, and take until it is full.

### If you cannot cut

A leaves 20 kg free after B, and C does not fit. An item that is worth less per kilo can fit the space better.

In random tests, the worst case of the rule got 84% of the best value. But you can build a much worse one. With capacity 100, a 1 kg item worth 2, and a 100 kg one worth 100: the rule takes the small one, and gets **2** instead of **100**.

### The table

For each item, there are two possibilities: do not take it, or take it and use what is left in the best way. It is [dynamic programming](dynamic-programming-fundamentals):

```java
static long knapsack(int[] weight, int[] value, int capacity) {
    long[] best = new long[capacity + 1];          // best[c]: highest value that fits in c
    for (int i = 0; i < weight.length; i++)
        for (int c = capacity; c >= weight[i]; c--)    // from the end to the start
            best[c] = Math.max(best[c], best[c - weight[i]] + value[i]);
    return best[capacity];
}
```

### The direction of the loop

The capacity loop goes from the **end to the start**. If you invert it, the example above gives **300**: item A five times.

The reason: `best[c - weight[i]]` should be the answer **without** this item. From the start to the end, this position has already been changed, and may already include it.

It is not always a mistake. If you can repeat items, as with coins, the direction from start to end is the correct one.

### The time depends on the number, not on the quantity

With 100 items:

| Capacity | Time |
|---|---|
| 10 thousand | 0.6 ms |
| 1 million | 58 ms |
| 100 million | **6.1 s** |

The number of items did not change. Measuring in grams instead of kilos makes it 1,000 times slower. It is only a good algorithm if the capacity is a small number.

Trying all the combinations is worse: with 25 items, it took 1.3 s, and each extra item doubles that. No algorithm is known that is fast in all cases. See [P and NP](p-vs-np-and-reducibility).

## Trade-offs

- **Is almost the best enough?** Use the greedy rule, compare with the most valuable item alone, and keep the greater one. It never gives less than half of the best.
- **Large weights**: round them. You lose a little precision, and gain a lot of time.
- **Decimal weights**: turn them into whole numbers first.
- **Which items?** The code gives only the value. To know which ones, store the choices, as with the coins.
- **Real restrictions**: "if you take A, you must take B" is no longer this problem. Use an optimization library.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4th Edition (MIT Press, 2022) — Chapter 15 "Greedy Algorithms", Section 15.2 "Elements of the greedy strategy" (knapsack problem setup, optimal-substructure argument for both variants, and Figure 15.3's counterexample), pp. 428-431 — book
- [Comparator — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Comparator.html) — doc
