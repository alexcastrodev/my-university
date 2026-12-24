---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In a list of 1 million numbers, which group of k numbers in a row has the largest sum? Measured in Java 25:

| Size of the group | Adding everything again | Sliding |
|---|---|---|
| 10 | 4.5 ms | 0.8 ms |
| 1,000 | 413 ms | 0.8 ms |
| 10,000 | **4,143 ms** | **0.8 ms** |

Two neighboring groups are almost equal: one number leaves and another enters. A **sliding window** updates the sum with these two, and does not repeat the rest. The size of the group stops mattering.

This lesson shows the window with a fixed size, the one that grows and shrinks, and when the idea gives a wrong answer.

## Use Cases

- The average of the last 7 days, for each day.
- Limiting requests: how many this client made in the last minute.
- The longest or shortest stretch of a list or text that meets a condition.

## Deep Dive

### Fixed size

```java
static long maxSum(int[] a, int size) {   // size from 1 to a.length
    long sum = 0;
    for (int i = 0; i < size; i++) sum += a[i];
    long best = sum;
    for (int i = size; i < a.length; i++) {
        sum += a[i] - a[i - size];   // one enters, one leaves
        best = Math.max(best, sum);
    }
    return best;
}
```

Each number enters once and leaves once. There are 2 operations per number, with a window of 10 or of 10 thousand.

### A window that grows and shrinks

What is the longest stretch of a text without repeated letters? Now the size changes. The right side always advances. The left side advances only when the window breaks the rule.

```java
static int longestWithoutRepeat(String s) {
    var last = new HashMap<Character, Integer>();
    int left = 0, best = 0;
    for (int right = 0; right < s.length(); right++) {
        Integer seen = last.put(s.charAt(right), right);
        if (seen != null && seen >= left) left = seen + 1;
        best = Math.max(best, right - left + 1);
    }
    return best;
}
```

With `abcabcbb`:

| Enters | Window | Size |
|---|---|---|
| a | `a` | 1 |
| b | `ab` | 2 |
| c | `abc` | **3** |
| a | `bca` | 3 |
| b | `cab` | 3 |
| c | `abc` | 3 |
| b | `cb` | 2 |
| b | `b` | 1 |

The condition `seen >= left` is easy to forget. The last position of a letter may be from **before** the window, and then it does not matter.

### The shortest one that is enough

The opposite question: what is the shortest stretch with a sum of at least `target`? Now shrink while the window **still** meets the condition:

```java
static int shortestWithSum(int[] a, long target) {   // a has no negative numbers
    int left = 0, best = Integer.MAX_VALUE;
    long sum = 0;
    for (int right = 0; right < a.length; right++) {
        sum += a[right];
        while (left <= right && sum >= target) {
            best = Math.min(best, right - left + 1);
            sum -= a[left++];
        }
    }
    return best == Integer.MAX_VALUE ? -1 : best;
}
```

### Why two loops are not n²

There is a `while` inside the `for`, but `left` never goes back. In the whole run it advances at most n times, no matter in which step. Add the n steps of `right`, and it is at most 2n. It is the same reasoning of [amortized analysis](amortized-analysis).

### When it gives a wrong answer

The shrinking window assumes that removing a number makes the sum smaller. With a negative number, removing makes it **larger**. With `[5, -4, 3, 4]` and target 7:

- the code answers 4, the whole list;
- the right answer is 2, with `3 + 4`.

When 4 enters, the sum is 8. The code removes the 5, the sum falls to 3, and it stops. It never sees that, removing the -4 as well, the sum would go back to 7.

The rule: the window that grows and shrinks works when **making it larger only pushes to one side**. With negatives, you need another technique, such as cumulative sums. The window with a fixed size has no such problem, because it does not make decisions.

## Trade-offs

- **Only neighboring items**: if you can skip items, it is another kind of problem, such as the [longest common subsequence](longest-common-subsequence).
- **It must be possible to undo**: a sum can be undone by subtracting. The maximum cannot: when the largest one leaves, who is the new largest? For this, keep a queue with the candidates.
- **Decimal numbers accumulate errors**: with `double`, the sum of the window over `[1e16, 1, 1]` with size 2 ended in 0, and the right one is 2. Recalculate from time to time.
- **Letters and `char`**: `ação` works, but an emoji uses two `char` in Java. For real text, use `codePoints()`.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 16 "Amortized Analysis," Section 16.1 (the aggregate method this technique's O(n) bound relies on) — book
- Jon Bentley, *Programming Pearls*, 2nd Edition (Addison-Wesley, 2000) — Column 8, "Algorithm Design Techniques" — the maximum-subarray problem's evolution from a cubic brute force to a single linear scan, the direct intellectual ancestor of the sliding-window shape — book
