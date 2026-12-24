---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

For each day, how many days until a **warmer** one? With 200 thousand days, in Java 25:

| Temperatures | Looking ahead from each day | Stack |
|---|---|---|
| Random | 57 ms | 1.3 ms |
| Always getting colder | **2,480 ms** | **0.16 ms** |

With random ones, a warmer day appears soon, and two loops are not so bad. When it always gets colder, each day looks until the end and finds nothing.

The stack looks at the question from the other side: instead of each day looking for the next one, **each new day answers for those who were waiting**.

This lesson shows how it works, and how to use the same idea in a harder problem.

## Use Cases

- The next larger or next smaller item, for each item of a list.
- For each day, how many days in a row the price was lower.
- The largest rectangle inside a bar chart.

## Deep Dive

### Who is still waiting

Go through the days. The stack stores the days that have not found a warmer one yet. When a new day arrives:

1. While the day on top is colder than today, it has found its answer. Remove it.
2. Today enters the stack, to wait.

With 23, 24, 25, 21, 19, 22, 26, 23:

| Day | Temperature | Who gets an answer | Who is still waiting |
|---|---|---|---|
| 0 | 23 | | 23 |
| 1 | 24 | day 0: 1 day | 24 |
| 2 | 25 | day 1: 1 day | 25 |
| 3 | 21 | | 25, 21 |
| 4 | 19 | | 25, 21, 19 |
| 5 | 22 | day 4: 1 day, day 3: 2 days | 25, 22 |
| 6 | 26 | day 5: 1 day, day 2: 4 days | 26 |
| 7 | 23 | | 26, 23 |

Look at the last column: it always goes from the warmest to the coldest. This is what **monotonic** means. And that is why checking the top is enough: if today is not warmer than the top, it is not warmer than anyone below.

### The code

```java
static int[] daysUntilWarmer(int[] temperature) {
    int n = temperature.length, top = 0;
    int[] answer = new int[n];
    int[] waiting = new int[n];   // a stack of days that did not find a warmer one
    for (int day = 0; day < n; day++) {
        while (top > 0 && temperature[waiting[top - 1]] < temperature[day]) {
            int before = waiting[--top];
            answer[before] = day - before;
        }
        waiting[top++] = day;
    }
    return answer;   // 0 for whoever is still waiting
}
```

The stack stores the **day**, and not the temperature. With the day, you find the temperature, and also calculate the distance.

### Why it is linear

There is a `while` inside the `for`, but each day enters the stack once and leaves at most once. In total, there are at most 2n operations. It is the reasoning of [amortized analysis](amortized-analysis).

### Largest rectangle

Bars side by side, each one with a height. What is the largest rectangle that fits inside them? With `[2, 1, 5, 6, 2, 3]`, it is 10: height 5, over the bars 5 and 6.

For each bar, ask: how far can a rectangle with **my** height go? Until the first lower bar on each side. Now the bars that wait are the ones that can still grow, from the lowest to the highest:

```java
static long largestRectangle(int[] height) {
    int n = height.length, top = 0;
    int[] stack = new int[n];
    long best = 0;
    for (int i = 0; i <= n; i++) {
        int now = i == n ? 0 : height[i];   // a 0 at the end empties the stack
        while (top > 0 && height[stack[top - 1]] >= now) {
            long h = height[stack[--top]];
            int left = top == 0 ? 0 : stack[top - 1] + 1;
            best = Math.max(best, h * (i - left));
        }
        if (i < n) stack[top++] = i;
    }
    return best;
}
```

When a lower bar arrives, the one on top cannot continue. Its right limit is the bar that arrived. Its left limit is the one below it in the stack.

With 200 thousand random bars, testing all the stretches took **10 seconds**, and the stack, 1.3 ms.

### Equal values

Decide what to do with ties. In "warmer", an equal day does not count, so the code uses `<`. If "equal or warmer" were enough, it would be `<=`. It does not cause an error: it only gives another answer. Test with repeated values.

## Trade-offs

- **It solves "the next one that..."**: for the largest value of any stretch, you need another structure.
- **One direction at a time**: for the previous one, instead of the next one, look at who stays on top when the item enters.
- **An array as a stack**: here it avoids creating objects, as an `ArrayDeque<Integer>` would. In common code, `ArrayDeque` is clearer.
- **Window that moves**: for the largest one among the last k, use the same idea with a queue with two ends. See [sliding window](sliding-window).

## Documentation Links

- Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 16 "Amortized Analysis," Section 16.1 (the stack-with-MULTIPOP example this technique's O(n) bound is a direct application of) — book
- Robert Sedgewick, Kevin Wayne — Algorithms, 4th Edition (Addison-Wesley, 2011) — Section 1.3, "Bags, Queues, and Stacks" — book
