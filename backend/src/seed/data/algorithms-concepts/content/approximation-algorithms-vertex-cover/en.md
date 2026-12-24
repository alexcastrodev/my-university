---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Each corridor joins two places. You want to put cameras in the places, so that **every** corridor has a camera at one of its ends. What is the smallest number of cameras?

It is the **vertex cover**, one of the [hard problems](p-vs-np-and-reducibility). But if you accept up to **twice** the minimum, 5 lines are enough. With 1 million places and 5 million corridors, it took 387 ms in Java 25.

A heuristic says "it usually works well". An **approximation algorithm** says "it is **never** worse than this", and proves it. This lesson shows how that is possible, even without knowing the best answer.

## Use Cases

- Choosing where to put monitors in a network, to see all the links.
- Any hard problem in which you need to promise a limit.

## Deep Dive

### The algorithm

Take a corridor that nobody watches. Put cameras at **both** ends. Repeat.

```java
record Link(int a, int b) {}

static Set<Integer> cover(List<Link> links) {
    var chosen = new HashSet<Integer>();
    for (Link link : links)
        if (!chosen.contains(link.a()) && !chosen.contains(link.b())) {
            chosen.add(link.a());                  // take both ends
            chosen.add(link.b());
        }
    return chosen;
}
```

It seems wasteful to put two. It is this waste that allows the proof.

### Why never more than double

Look at the corridors where it put the two cameras. None of them shares an end with another, because it only chose corridors without any camera.

So the best solution **also** needs at least one camera in each of these corridors, and they are all different. If there are 10 corridors, the best uses at least 10. We used 20.

This is the trick: we do not know the best, but we know something that is **smaller than or equal** to it. And we compared ourselves with that.

### What seems better may not be

It seems smarter to put the camera in the place with the most corridors. The average of 200 small networks, with 16 places and 24 corridors:

| How | Cameras |
|---|---|
| Both ends (with guarantee) | 11.91 |
| The place with most corridors | **7.69** |
| The best possible | 7.42 |

On average, it is much better. But it does **not** have the guarantee of double: there are networks built so that the error grows with the size.

In practice, run both, and keep the smaller. You have the good average, and the guarantee.

### Another example: the shortest route

For the route through all the cities, if the direct path is never longer than a detour:

1. Make the [minimum spanning tree](minimum-spanning-trees).
2. Walk through it, skipping the cities already visited.

The best route, without one of its links, is a tree. So it is at least as long as the minimum tree. And walking through the whole tree passes twice through each link. Result: **at most double**.

In 30 tests with 13 cities, compared with the best route:

| How | On average | Guarantee |
|---|---|---|
| By the tree | 20% longer | at most double |
| Always to the nearest city | 11% longer | no fixed limit |
| The nearest, and then undoing crossings | **1.1% longer** | no fixed limit |

Again: the one with the guarantee is not the best on average.

## Trade-offs

- **The guarantee is about the worst case**: do not choose only by it. Measure with your data.
- **Some problems do not accept any**: if a detour can be shorter than the direct path, no fast algorithm guarantees any limit for the route, unless P = NP.
- **Weights change the problem**: if each camera has a different price, this algorithm loses the guarantee. See [rounding](set-covering-and-lp-rounding).
- **Small cases**: with few dozen places, a solver gives the exact answer.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 35 "Approximation Algorithms", Sections 35.1-35.2, pp. 1106-1114](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
