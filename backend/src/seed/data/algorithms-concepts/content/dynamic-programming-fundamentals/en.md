---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have coins of 1, 4, 5 and 10. What is the fewest number of coins that give a certain amount?

A simple recursion tries each coin, and solves the rest. Measured in Java 25:

| Amount | Calls of the recursion | Steps with a table |
|---|---|---|
| 20 | 4,947 | 80 |
| 30 | 302,782 | 120 |
| 40 | **18,512,527** | **160** |

Each 10 more multiply the calls by 60. The reason: it solves the **same** amounts thousands of times. **Dynamic programming** is solving each one only once, and storing the answer.

This lesson shows how to recognize these problems, and how to build the table.

## Use Cases

- Comparing texts, as `diff` does: [longest common subsequence](longest-common-subsequence).
- Suggesting corrections for a word: [edit distance](edit-distance-levenshtein).
- Choosing what fits in a limit: [knapsack](knapsack-01-vs-fractional).

## Deep Dive

### The recursion that repeats

```java
static int slow(int[] coins, int amount) {
    if (amount == 0) return 0;
    int best = Integer.MAX_VALUE;                  // impossible
    for (int coin : coins)
        if (coin <= amount) {
            int rest = slow(coins, amount - coin);
            if (rest != Integer.MAX_VALUE) best = Math.min(best, rest + 1);
        }
    return best;
}
```

To give 40, it asks for 39, 36, 35 and 30. To give 39, it asks again for 35. And 35 is calculated from zero each time.

There are only 40 different amounts. It is 18 million calls for 40 different questions.

### The table

Solve from the smallest to the largest. When you reach 40, the answers it needs are ready:

```java
static int fewestCoins(int[] coins, int amount) {
    int[] best = new int[amount + 1];              // best[v]: fewest coins that add up to v
    for (int v = 1; v <= amount; v++) {
        best[v] = Integer.MAX_VALUE;
        for (int coin : coins)
            if (coin <= v && best[v - coin] != Integer.MAX_VALUE)
                best[v] = Math.min(best[v], best[v - coin] + 1);
    }
    return best[amount];                           // MAX_VALUE: impossible
}
```

For 1 million, it took 11 ms.

There is also a middle way: keep the recursion, and store each answer in a map before returning it. This is called **memoization**. It is easy to add to code that already exists, but a very deep recursion can bring down the stack.

### Why not take the largest coin?

It is what we do at the supermarket. But for 8, taking the largest first gives 5 + 1 + 1 + 1, 4 coins. The best is 4 + 4, only **2**.

With these coins, always taking the largest was worse for 19 of the first 100 amounts. This strategy is called [greedy](greedy-algorithms-activity-selection), and it needs a proof.

### Which coins?

The table gives how many. To know which ones, store at each step the choice that won, and walk backwards:

```java
static List<Integer> whichCoins(int[] coins, int amount) {
    int[] best = new int[amount + 1], last = new int[amount + 1];
    for (int v = 1; v <= amount; v++) {
        best[v] = Integer.MAX_VALUE;
        for (int coin : coins)
            if (coin <= v && best[v - coin] != Integer.MAX_VALUE && best[v - coin] + 1 < best[v]) {
                best[v] = best[v - coin] + 1;
                last[v] = coin;                    // the choice that won
            }
    }
    if (best[amount] == Integer.MAX_VALUE) return List.of();
    var used = new ArrayList<Integer>();
    for (int v = amount; v > 0; v -= last[v]) used.add(last[v]);
    return used;
}
```

This works for almost every problem with a table.

### How to recognize it

Two signs, together:

1. **The best answer is made of best answers of smaller problems.** If the best way to give 40 ends with a 5, the rest is the best way to give 35.
2. **The smaller problems repeat.** If they do not repeat, storing them gains nothing. In [merge sort](mergesort), each half is different, and a table does not help.

### The recipe

1. Say in one sentence what each position stores. Here: "the fewest coins that add up to `v`".
2. Write how to get it from smaller ones.
3. Fill in the smallest cases.
4. Choose an order in which the smaller ones come first.

Almost all the difficulty is in step 1. If the sentence is confusing, the code will be too.

## Trade-offs

- **Memory in exchange for time**: often only the last row of the table is needed.
- **The table can be too large**: if the amount is 10 billion, there are 10 billion positions.
- **Table or memoization**: the table is faster and safe for the stack. Memoization calculates only what is needed.
- **Test with a slow version**: write the simple recursion, and compare the two with small random cases. It is how the code of this lesson was checked.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 14 "Dynamic Programming" (opening) and Section 14.1 "Rod cutting", pp. 361-372 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 14.3 "Elements of dynamic programming", pp. 382-390 — book
- [Arrays — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Arrays.html) — doc
