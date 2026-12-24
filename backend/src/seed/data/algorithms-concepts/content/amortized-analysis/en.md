---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I added 10 million items to an `ArrayList`, in Java 25:

| | Time |
|---|---|
| Average of each `add` | **4 ns** |
| The slowest `add` | **19 ms** |

One of them was almost 5 million times slower than the average. That one found the array full, and had to create a larger one and copy everything. (Pauses of the garbage collector may be in this number too.)

So, is `add` fast or slow? **Amortized analysis** answers: add up a whole sequence of operations, and divide. If the expensive ones are rare enough, each one costs little, **guaranteed**.

## Use Cases

- Understanding why `ArrayList`, `StringBuilder` and `HashMap` are fast although they copy everything sometimes.
- Choosing how much a structure of yours should grow.
- Knowing when the average deceives: games, trading, anything with a deadline in each operation.

## Deep Dive

### An Array That Grows

```java
class Numbers {
    private int[] items = new int[10];
    private int size;

    void add(int value) {
        if (size == items.length) items = Arrays.copyOf(items, size * 2);
        items[size++] = value;
    }
}
```

What matters is how much it grows. I counted the copies to reach 1 million items:

| On being full | Copies per item | Times that it grew |
|---|---|---|
| Double (`× 2`) | **1.3** | 17 |
| 50% more (`× 1.5`, the `ArrayList`) | 2.4 | 29 |
| 1,000 more | **499.5** | 1,000 |

Growing by a **percentage** gives a constant cost, for any size. Growing by a **fixed amount** becomes quadratic: with 10 million, there would be 5,000 copies per item.

### Why It Works

Think of a coin saved for later. Each `add` pays 3: one to write the item, and two saved. When an array of 8 is full, the last 4 to enter saved 8 coins, and it is exactly the price of copying 8.

```mermaid
flowchart LR
    A["add: pays 3"] --> B["1 to write"]
    A --> C["2 saved"]
    C --> D["array full: the savings pay for the copy"]
```

The savings are never negative, so the average never passes 3. This is called the **accounting method**. There are two others with the same result: adding everything up (*aggregate*), and measuring the "energy" stored in the structure (*potential*).

### It Is Not Luck

| | Says |
|---|---|
| **Average case** | "with normal data, it is usually fast" |
| **Amortized** | "any sequence of n operations costs at most this" |

The first depends on the data, and can be broken by whoever chooses them. The second is a guarantee. Quicksort is of the first type, and `ArrayList.add`, of the second.

### Where You Already Use It

- **`StringBuilder`**: doubles. Using `text += piece` in a loop is growing by a fixed amount, and becomes quadratic.
- **`HashMap`**: doubles at 75%, and redistributes everything.
- **A queue with two stacks**: each item changes stack only once.
- **[Union-Find](union-find-disjoint-sets)**: each search shortens the path of the next ones.

### Watch the Way Back

If it doubles on being full and halves on reaching half, adding and removing one item at the limit copies everything **every time**. Shrink only at a quarter of the use. `ArrayList` solves it by never shrinking by itself.

## Trade-offs

- **Growing more** copies less and wastes more memory: on doubling, up to half may be empty.
- **If you know the size, say it**: `new ArrayList<>(n)` avoids all the copies.
- **The average does not help whoever got the bad moment.** If each operation has a deadline, use a structure that spreads the work, as Redis does: it moves its hash table little by little.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 16 "Amortized Analysis," Sections 16.1–16.3, pp. 447–459 — book
- [Oracle Java SE Documentation — ArrayList](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/ArrayList.html) — doc
