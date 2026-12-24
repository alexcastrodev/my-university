---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You want the **best** combination, and there are too many to test. The idea of branch and bound: before exploring a path, calculate **the most** it could give. If that does not beat what you already have, discard the whole path.

With the [knapsack](knapsack-01-vs-fractional), and random items, in Java 25:

| Items | Combinations | Steps |
|---|---|---|
| 25 | 33 million | 97 |
| 40 | 1.1 trillion | 109 |
| 100 | 1.3 × 10³⁰ | **449** |

It took less than 0.1 ms, and the answer is the exact best one, confirmed by another algorithm.

But it is not magic. In a case built to be bad, with only 30 items, there were **607 million** steps. This lesson shows how it works, and what makes the difference.

## Use Cases

- Choosing projects, cargo, or investments with a limit.
- Delivery routes and production schedules.
- It is the base of the solvers for integer programming.

## Deep Dive

### A limit that is easy to calculate

How do you know the most a path can give, without exploring it? Solve an **easier** version of the problem.

In the knapsack, pretend that items can be cut. The [greedy](greedy-algorithms-activity-selection) rule solves this immediately. The real answer, without cutting, is never better than that.

### Watch it

Capacity 50. A weighs 10 and is worth 60. B weighs 20 and is worth 100. C weighs 30 and is worth 120. `+A` means to take A, and `-A` to leave it.

```viz
type: tree
insert n0 start | Value 0. At most 240 from here.
insert n1 +A parent=n0 side=left | Value 60. At most 240 from here.
recolor n1 best | The best so far: 60.
insert n2 +B parent=n1 side=left | Value 160. At most 240 from here.
recolor n1 open | It is no longer the best.
recolor n2 best | The best so far: 160.
insert n3 -C parent=n2 side=right | Value 160. At most 160 from here.
insert n4 -B parent=n1 side=right | Value 60. At most 180 from here.
insert n5 +C parent=n4 side=left | Value 180. At most 180 from here.
recolor n2 open | It is no longer the best.
recolor n5 best | The best so far: 180.
insert n6 -C parent=n4 side=right | Value 60. At most 60 from here.
insert n7 -A parent=n0 side=right | Value 0. At most 220 from here.
insert n8 +B parent=n7 side=left | Value 100. At most 220 from here.
insert n9 +C parent=n8 side=left | Value 220. At most 220 from here.
recolor n5 open | It is no longer the best.
recolor n9 best | The best so far: 220.
insert n10 -C parent=n8 side=right | Value 100. At most 100 from here.
insert n11 -B parent=n7 side=right | Value 0. At most 120 from here.
recolor n11 pruned | At most 120, and we already have 220: cut.
```

### The code

```java
record Item(int weight, int value) {}

static long best(List<Item> items, int capacity) {
    var sorted = items.stream()
            .sorted(Comparator.comparingDouble((Item i) -> -(double) i.value() / i.weight())).toList();
    return search(sorted, 0, capacity, 0, 0);
}

static long search(List<Item> items, int i, int room, long value, long best) {
    best = Math.max(best, value);
    if (i == items.size() || value + limit(items, i, room) <= best) return best;    // cannot win
    Item item = items.get(i);
    if (item.weight() <= room)
        best = search(items, i + 1, room - item.weight(), value + item.value(), best);
    return search(items, i + 1, room, value, best);
}

static double limit(List<Item> items, int i, int room) {    // as if items could be cut
    double sum = 0;
    for (; i < items.size() && items.get(i).weight() <= room; i++) {
        room -= items.get(i).weight();
        sum += items.get(i).value();
    }
    return i == items.size() ? sum : sum + (double) items.get(i).value() * room / items.get(i).weight();
}
```

Two details do almost all the work:

- **Items worth most per kilo come first**: this way, a good answer appears early, and cuts more.
- **It tries to take before leaving**: for the same reason.

### The bad case

I made items whose value is equal to the weight, all even, with an odd capacity. The limit always says "it is possible to fill it all", and this is never true. So it never cuts:

| Items | Steps | Time |
|---|---|---|
| 25 | 14.8 million | 131 ms |
| 30 | **607.6 million** | 5,342 ms |

The quality of the limit decides everything. If it is far from the truth, you are testing everything.

### For other problems

You need two things: a way of dividing (take or not, go to city X or Y), and an optimistic limit. For the limit, remove a difficult rule:

| Problem | Easier version |
|---|---|
| Knapsack | items can be cut |
| Shortest route through all the cities | [minimum spanning tree](minimum-spanning-trees) |
| Whole numbers | [linear programming](linear-programming-formulation-and-duality), with fractions |

## Trade-offs

- **You can stop halfway**: there is always a best answer so far, and the limit says how far it is from the ideal. Solvers show this as the "gap".
- **The time is hard to predict**: two problems of the same size can take 0.1 ms or hours.
- **The limit cannot be pessimistic**: if it says less than what is possible, you discard the best answer without knowing.
- **An expensive limit**: a better limit cuts more, but costs more at each step. Measure both.
- **In real work, use a solver**: OR-Tools, HiGHS or CBC have decades of improvements.

## Documentation Links

- [Hamdy A. Taha, *Operations Research: An Introduction*, 10th Edition (Pearson, 2017) — Chapter on Integer Linear Programming (Branch and Bound and 0-1 implicit enumeration)](https://www.pearson.com/en-us/subject-catalog/p/operations-research-an-introduction/P200000003528/9780137526567) — book
- [Branch and bound — Wikipedia](https://en.wikipedia.org/wiki/Branch_and_bound) — doc
