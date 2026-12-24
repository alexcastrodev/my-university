---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A `TreeSet` is a set that is always in order. It is useful, and has a trap that loses data:

```java
record Player(String name, int points) {}

var ranking = new TreeSet<Player>(Comparator.comparingInt(Player::points));
ranking.add(new Player("Ana", 90));      // true
ranking.add(new Player("Bruno", 90));    // false: Bruno is not in the set
```

There is no exception. For the `TreeSet`, two elements are the same when the **comparison gives 0**, and it never asks `equals`. As the comparison only looks at the points, Ana and Bruno are "the same".

This lesson shows how to avoid this, and what it does best: finding the **nearest** value.

## Use Cases

- Finding the nearest: the next free time, the last price before a date.
- Taking a stretch: everything between two dates.
- Values that arrive all the time and need to be always in order.

## Deep Dive

I measured with Java 25.

### Always break the tie

Add to the comparison something that distinguishes the elements:

```java
var ranking = new TreeSet<Player>(
        Comparator.comparingInt(Player::points).thenComparing(Player::name));
```

Now both are in it. The rule: if two objects are different, the comparison must not give 0.

### Finding the nearest

```java
var set = new TreeSet<>(List.of(10, 20, 30, 40));

set.floor(25);        // 20: the largest that is not above
set.ceiling(25);      // 30: the smallest that is not below
set.lower(20);        // 10: strictly smaller
set.higher(20);       // 30: strictly larger
set.floor(5);         // null: there is none

set.subSet(20, 40);   // [20, 30]: includes the 20, not the 40
set.descendingSet();  // [40, 30, 20, 10]
```

It is this that a `HashSet` does not do. With 1 million numbers, finding the nearest one below, 1,000 times:

| How | Time |
|---|---|
| Tree | **0.35 ms** |
| Going through everything in a `HashMap` | about 12 seconds |

### How it finds it so quickly

Inside, there is a [red-black tree](/algorithms/algorithms-concepts/red-black-trees). At each step, half of the values are discarded:

```viz
type: tree
insert a 40 | Insert 40.
insert b 20 parent=a side=left | 20 is smaller: left.
insert c 60 parent=a side=right | 60 is larger: right.
insert d 10 parent=b side=left | 10: left of 40, left of 20.
insert e 30 parent=b side=right | 30: left of 40, right of 20.
mark a | floor(25): 40 is too large. Go left.
mark b | 20 works. Is there one closer? Go right.
mark e | 30 is too large, and there is nothing on its left.
recolor b best | The answer is 20, in 3 steps.
```

With 1 million elements, there are about 20 steps.

### The stretch is a window, not a copy

`subSet`, `headSet` and `tailSet` show the original set. If you add 25 to the set, the window from 20 to 40 also shows it. And adding to the window something outside the limits gives `IllegalArgumentException: key out of range`.

For a copy, use `new TreeSet<>(set.subSet(20, 40))`.

### Do not change who is inside

I put an object in the set and then changed the field used in the comparison. `contains` answered `false`, and `remove` did not remove it. It continued there, in the wrong place, without anybody being able to find it.

Use [records](records-and-sealed-types), which do not change. Or remove, change, and add again.

### What does not enter

- `null`: gives `NullPointerException`.
- Objects without order, and without a `Comparator`: `ClassCastException`, already at the first `add`.

## Trade-offs

- **More expensive than the `HashSet`**: with 1 million random numbers, inserting took 782 ms against 81, and searching took 640 against 48. (I measured with the maps, which are what the sets use inside.)
- **If you only need the order at the end**, put it in a list and sort: 193 ms against 686 ms.
- **For the largest or the smallest only**, look at the [`PriorityQueue`](priority-queue).
- **Several threads**: use `ConcurrentSkipListSet`.

## Lab

In this lab you get the `ScoreBoard` class, which keeps scores in a `TreeSet<Integer>`, and you use the always-sorted storage and the closest-match lookups of `NavigableSet` (`ceiling` and `floor`) instead of sorting a list every time you need order. The core idea is to notice that a `TreeSet` already keeps everything sorted and answers questions a plain `Set` cannot.

**The scenario**

A scoreboard records the scores of a game and must tell the highest, the lowest and which score is nearest to a target, upward or downward.

- `ScoreBoard.java`: holds `scores` (a `TreeSet<Integer>`). Every method is yours.

**What you will do, step by step**

1. **Record (TODO-00).** In `record()`, add the score. Recording one that already exists changes nothing, which is `Set` semantics.
2. **Extremes (TODO-01 and TODO-02).** `highest()` returns the largest and `lowest()` the smallest. When nothing has been recorded, let the natural exception happen, without catching and rethrowing. Think about which `TreeSet` method throws in that case instead of returning `null`.
3. **Neighbor upward (TODO-03).** In `closestAtLeast()`, return the smallest recorded score that is `>= target`, or `null` if none qualifies. That is `ceiling`.
4. **Neighbor downward (TODO-04).** In `closestAtMost()`, return the largest recorded score that is `<= target`, or `null`. That is `floor`.

**How you know you are done**

`mvn test` is all green. You should be able to explain why none of these methods needed to sort anything and what `ceiling` and `floor` return when the target is already in the set.

**Optional challenges**

- **TODO-05:** implement `between()`, returning every score in the inclusive range `[low, high]` as a `SortedSet<Integer>`.

**Prerequisites:** basic Java syntax and familiarity with the `Set` interface.

**How to run it:** clone the repository, go into `java-concepts/tree-set` and run `mvn test` (or, from the root, `mvn -pl java-concepts/tree-set test`). The pending methods throw `UnsupportedOperationException("Not implemented yet.")` with a `TODO-NN` comment, so the red tests are your checklist.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, pp. 592–593 — book
- [TreeSet — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/TreeSet.html) — doc
- [NavigableSet — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/NavigableSet.html) — doc
