---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

There are 100 people and 100 tasks. Each person knows how to do up to 3 of them, and each task needs only one person. How many tasks can be done?

I compared two ways in Java 25. The average of 200 random cases:

| How | Tasks done |
|---|---|
| Each person takes the first free task | 82.4 |
| Allowing **changes** | **94.1** |

The second is always the best possible. The whole difference is in one question: "can you change to another task, so that I can take yours?"

This lesson shows this algorithm, called **bipartite matching**, and what changes when each choice has a cost.

## Use Cases

- People and shifts, drivers and rides, rooms and classes.
- Assigning tasks to servers that support them.
- Linking objects between two frames of a video.

## Deep Dive

### Why the first free one is not enough

- Ana knows how to do **bread** or **cake**.
- Bruno only knows how to do **bread**.

Ana arrives first and takes bread. Bruno is left with nothing. But if Ana changes to cake, both have a task.

```mermaid
graph LR
  A["Ana"] ---|"changes to this one"| C["cake"]
  A -.-|"leaves"| P["bread"]
  B["Bruno"] ---|"can now enter"| P
```

### Asking to change

For each person, look at the tasks that they know how to do. If one is free, take it. If it has an owner, ask if the owner can change to another one. The owner does the same, and so on.

```java
static int[] match(List<List<Integer>> canDo, int tasks) {   // canDo.get(p): the tasks of person p
    int[] doneBy = new int[tasks];                           // who has each task
    Arrays.fill(doneBy, -1);
    for (int p = 0; p < canDo.size(); p++) place(p, canDo, doneBy, new boolean[tasks]);
    return doneBy;
}

static boolean place(int person, List<List<Integer>> canDo, int[] doneBy, boolean[] asked) {
    for (int task : canDo.get(person)) {
        if (asked[task]) continue;
        asked[task] = true;
        if (doneBy[task] == -1 || place(doneBy[task], canDo, doneBy, asked)) {   // free, or the owner can change
            doneBy[task] = person;
            return true;
        }
    }
    return false;
}
```

The `asked` array prevents asking about the same task twice in the same search. Without it, two people could ask each other forever.

When nobody else can enter by making changes, it is proved that the result is the maximum.

### How long it takes

With up to 3 tasks per person, placing 1,000 people took 3 ms, and 10,000 took 311 ms. For much larger cases, the **Hopcroft-Karp** algorithm finds many changes at once.

It is also a [maximum flow](max-flow-min-cut-ford-fulkerson) problem, with capacity 1 in each link.

### When each choice has a cost

Now everyone can do everything, but each one takes a different time:

| | Task 1 | Task 2 | Task 3 |
|---|---|---|---|
| Ana | 9 | **2** | 7 |
| Bruno | **6** | 4 | 3 |
| Carla | 5 | 8 | **1** |

If each one, in order, takes the fastest free one, the total is 2 + 3 + 5 = **10**. The best is 2 + 6 + 1 = **9**: Bruno gives up his fastest one, because it is worth more to Carla.

With 50 people and random costs from 1 to 100, the difference is large (average of 200 cases):

| How | Total cost |
|---|---|
| In a line, each one takes the cheapest | 377.9 |
| The best | **183.5** |

### The Hungarian algorithm

The idea: subtracting the same value from a whole row does not change who is the best choice. It only changes the total.

1. Subtract from each row its smallest value. Do the same with each column.
2. Now there are zeros. If you can choose one zero per row and per column, **it is the best**: no total can be less than zero.
3. If you cannot, adjust the values to create new zeros, and try again.

In the example above, steps 1 and 2 are already enough.

With 10 people, testing everything took 47 ms, and this algorithm less than 0.001 ms. With 1,000 people, it took 33 ms.

## Trade-offs

- **Do not write the Hungarian by hand**: it is easy to get wrong. In Python, use `scipy.optimize.linear_sum_assignment`. In Java, OR-Tools or JGraphT.
- **More people than tasks**: complete with imaginary tasks of cost 0.
- **More rules**: if a person can do two tasks, use flow. If there are groups of three, it is already one of the [hard problems](p-vs-np-and-reducibility).
- **The best total can be unfair**: one person can end up with all the bad options. If this matters, put it in the cost.
- **People that arrive over time**: you decide [without knowing the future](online-algorithms-caching-and-competitive-ratio). Waiting a few seconds and deciding for a group usually gives better results.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 25.1 "Maximum bipartite matching (revisited)" and Section 25.3 "The Hungarian algorithm for the assignment problem", pp. 705-716, 723-739](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
