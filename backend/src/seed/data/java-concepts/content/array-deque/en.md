---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You need a queue: whoever arrives first leaves first. With a list, `remove(0)` works, but each removal pushes **everyone** one position. In Java 25, with the queue always at the same size and 100 thousand people entering and leaving:

| Size of the queue | `ArrayList.remove(0)` | `LinkedList` | `ArrayDeque` |
|---|---|---|---|
| 1,000 | 11 ms | 1.3 ms | **0.9 ms** |
| 100,000 | **852 ms** | 3.0 ms | **1.3 ms** |

`ArrayDeque` puts in and takes out at both ends, always quickly. That is why it serves as a queue and as a stack. This lesson shows how to use it, and how it does this.

## Use Cases

- Stack: undo, matching parentheses, depth-first search.
- Queue: tasks in order, [breadth-first search](/algorithms/algorithms-concepts/breadth-first-search).
- The last N items: put in at one end, take out at the other.

## Deep Dive

### One class, two uses

```java
Deque<String> stack = new ArrayDeque<>();
stack.push("home");
stack.push("products");
stack.pop();                      // "products": the last one to enter

Queue<String> queue = new ArrayDeque<>();
queue.add("Ana");
queue.add("Bruno");
queue.poll();                     // "Ana": the first one to enter
```

| Use | Put in | Take out | Look |
|---|---|---|---|
| Stack | `push` | `pop` | `peek` |
| Queue | `add` | `poll` | `peek` |

Declare the variable as `Deque` or `Queue`. It says how you intend to use it.

### When it is empty

- `pop()` and `remove()` throw `NoSuchElementException`.
- `poll()` and `peek()` return `null`.

Choose by the meaning: if being empty is an error, use the first ones. If it is normal, use the others.

### How it works: a circular array

It is a common array, with two markers: where it begins and where it ends. Taking out the first one only **moves the marker**. Nobody changes place.

When the end of the array arrives, it goes back to the beginning, where there is already space:

| Position | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|
| Ana, Bruno and Carla arrive | | | Ana | Bruno | Carla |
| Ana leaves, Davi arrives | **Davi** | | | Bruno | Carla |

The order continues to be Bruno, Carla, Davi. When it fills up, it creates a larger array, like `ArrayList`.

### Why not `Stack` or `LinkedList`

10 million operations as a stack:

| Class | Time |
|---|---|
| `ArrayDeque` | **14 ms** |
| `Stack` | 28 ms |
| `LinkedList` | 71 ms |

- `Stack` is from 1996, locks at each operation, and accepts `get(3)`, which a stack should not have. And it goes through the elements from the bottom to the top.
- `LinkedList` creates one object per item, scattered through the memory.

The Java documentation itself says that `ArrayDeque` is likely to be faster than `Stack` as a stack, and than `LinkedList` as a queue.

### Pattern: visiting everything

```java
Queue<Node> toVisit = new ArrayDeque<>();
toVisit.add(start);
while (!toVisit.isEmpty()) {
    Node now = toVisit.poll();
    if (seen.add(now)) toVisit.addAll(now.neighbors());
}
```

## Trade-offs

- **It does not accept `null`**: it gives `NullPointerException`. This is because `poll` uses `null` to say "empty".
- **It does not have `get(i)`**: if you need the item in the middle, use [`ArrayList`](array-list).
- **Two with the same items are not `equals`**: it compares only if it is the same object. To compare, copy to lists.
- **It is not for several threads**: use a [`BlockingQueue`](blocking-queues-and-producer-consumer).
- **It never decreases**: if it reached 1 million items, the array stays with that size.

## Lab

In this lab you get the `DequeToolkit` class, a collection of string utilities in which each one is naturally solved with a deque. You use `ArrayDeque` as a stack (`push` and `pop`) to match brackets and reverse text, and then use BOTH ends of the same deque at once to check a palindrome.

**The scenario**

Three classic problems, one structure.

- `DequeToolkit.isBalanced()`: tells whether every `(`, `[` and `{` has its matching close in the right order. `"([{}])"` is balanced, `"([)]"` and `"("` are not.
- `DequeToolkit.isPalindrome()`: tells whether the text reads the same backwards.
- `DequeToolkit.reverse()`: returns the text's characters reversed, as a `List<Character>`.
- `DequeToolkit.rotateLeft()`: optional, rotates a deque in place.

**What you will do, step by step**

1. **Balance brackets (TODO-00).** Use an `ArrayDeque<Character>` as a stack. Push each opening bracket. On each closing one, pop and check that it matches: an empty stack or a wrong pair means unbalanced. At the end the stack must be empty. Ignore any character that is not one of the six brackets.
2. **Check a palindrome (TODO-01).** Load every character into an `ArrayDeque<Character>` and repeatedly compare `pollFirst()` with `pollLast()`, until fewer than 2 characters remain. This is the deque being consumed from both ends at once.
3. **Reverse (TODO-02).** Push each character in order with `push()` and then `pop()` everything into the result list. The last in is the first out, and that is what reverses the text.

**How you know you are done**

`mvn test` is all green. You should be able to explain why `"([)]"` fails even though it has the same number of opens and closes, and why the stack and the two ends of the deque are different tools on the same class.

**Optional challenges**

- **TODO-03:** implement `rotateLeft()`, rotating the contents of the given deque left by `positions` IN PLACE: the first elements move to the end, keeping their relative order. Rotating `[1,2,3,4,5]` by 2 gives `[3,4,5,1,2]`. The hint is to do `pollFirst()` followed by `offerLast()` of the value, `positions` times.

**Prerequisites:** basic Java syntax and basics of arrays and `char[]`.

**How to run it:** clone the repository, go into `java-concepts/array-deque` and run `mvn test` (or, from the root, `mvn -pl java-concepts/array-deque test`). The pending methods throw `UnsupportedOperationException("Not implemented yet.")` with a `TODO-NN` comment, so the red tests are your checklist.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, pp. 594–595 — book
- [ArrayDeque — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/ArrayDeque.html) — doc
- [Deque — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Deque.html) — doc
