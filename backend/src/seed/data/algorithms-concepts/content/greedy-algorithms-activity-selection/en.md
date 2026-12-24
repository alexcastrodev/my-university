---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

There is one room and 200 requests for meetings on the same day. Which ones do you accept, to have the **greatest number** of meetings?

There are four rules that seem reasonable. The average of 300 random days, in Java 25:

| Choose first | Meetings in the room |
|---|---|
| The one that starts first | 13.8 |
| The one that asked first | 17.2 |
| The shortest | 26.4 |
| The one that **ends** first | **27.1** |

Only the last one always gives the maximum. The shortest almost gets there, and this is dangerous: it seems right in the tests.

A **greedy** algorithm makes the choice that seems best now, and never goes back. It is simple and fast. But it is only correct when it can be proved. This lesson shows how.

## Use Cases

- Scheduling the use of one resource: a room, a machine, a studio.
- Being the base of [Huffman](huffman-coding), [Dijkstra](dijkstra-shortest-paths) and [Kruskal](minimum-spanning-trees).
- Quick approximations, when the exact answer is too expensive.

## Deep Dive

### The code

```java
record Meeting(int start, int end) {}

static List<Meeting> mostMeetings(List<Meeting> requests) {
    var chosen = new ArrayList<Meeting>();
    int free = Integer.MIN_VALUE;                  // when the room becomes free
    for (Meeting m : requests.stream().sorted(Comparator.comparingInt(Meeting::end)).toList())
        if (m.start() >= free) { chosen.add(m); free = m.end(); }
    return chosen;
}
```

Sorting is the most expensive part. For 1 million requests, it took 255 ms.

### Watch it

The requests are already in order of the time they end:

```viz
type: moves
mark 0 | 9-10: the room is free. Choose it. Free again at 10.
mark 1 | 10-11: the room is free. Choose it. Free again at 11.
mark 2 | 9-12: the room is busy until 11. Skip it.
mark 3 | 11-13: the room is free. Choose it. Free again at 13.
mark 4 | 12-14: the room is busy until 13. Skip it.
---
9-10
10-11
9-12
11-13
12-14
```

### Why it is right

Take any best answer. Look at its first meeting. Exchange it for the one that ends first of all.

Does it still fit? Yes: it ends earlier or at the same time, so it does not get in the way of the next ones. And the number of meetings is the same. So there is a best answer that **starts with our choice**. For the rest of the day, repeat the reasoning.

This is the **exchange** argument, the most common way to prove a greedy algorithm: show that exchanging the choice of the best answer for yours makes nothing worse.

### Why the shortest is wrong

| Meeting | Time |
|---|---|
| A | 0 to 10 |
| B | 9 to 12 |
| C | 11 to 20 |

B is the shortest, and gets in the way of A and C. Choosing it first gives 1 meeting. The best is 2.

Try the exchange here: exchange A for B, and C no longer fits. The proof fails, and shows where the error is.

### How to test a rule

Before trying to prove it, look for a counterexample. Write a version that tries everything, generate thousands of small random cases, and compare. It takes a few minutes, and finds almost every wrong rule.

But no quantity of tests proves that it is right. For that, you need the argument.

### When it does not work

If each meeting has a **value** (a rent, for example), ending first is no longer enough: a long meeting can be worth more than three short ones. Then you need [dynamic programming](dynamic-programming-fundamentals). It is the same with [coins](dynamic-programming-fundamentals) and with the [knapsack](knapsack-01-vs-fractional).

## Trade-offs

- **Fast and simple, or wrong**: without a proof, treat the answer as an approximation, and say so in the code.
- **A small change breaks it**: values, two rooms, or breaks between meetings are other problems.
- **The goal matters**: here it is the number of meetings. The rule does not try to keep the room full.
- **Nobody liked the result?** The longest meetings almost never win. The best for the calculation may not be fair.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 15 "Greedy Algorithms", Sections 15.1 "An activity-selection problem" and 15.2 "Elements of the greedy strategy", pp. 415-430 — book
