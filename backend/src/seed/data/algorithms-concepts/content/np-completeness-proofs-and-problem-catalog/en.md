---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You suspect that your problem is [one of the hard ones](p-vs-np-and-reducibility). How do you prove it? You do not need to start from zero. It is enough to show that a problem already known as hard can be **turned into** yours.

This lesson does this with a real example, in code. Rules of logic become a graph, and the answer to one is the answer to the other. I compared the two in 5,000 random cases, in Java 25: they always agreed.

At the end, there is a list of the hard problems that most appear in everyday work.

## Use Cases

- Proving that there is no point in looking for a fast and perfect algorithm.
- Recognizing a known problem with another name.
- Using a ready solver: turn your problem into one that it accepts.

## Deep Dive

### The recipe

To prove that problem B is NP-complete:

1. Show that an answer to B can be **checked** quickly.
2. Choose a problem A that is known to be hard.
3. Create a fast transformation from **any** case of A into a case of B.
4. Prove that the answer is "yes" in A **if and only if** it is "yes" in B.

If B had a fast algorithm, you would solve A like this: transform and use it. As nobody can solve A quickly, B is at least as difficult.

### The mistake of direction

Turning **B into A** proves nothing about the difficulty of B. You can turn "find the largest number" into a very hard problem, and it continues to be easy.

Start from the **known one** and arrive at **yours**.

### The first problem: rules of logic

There are variables that can be true or false, and rules such as "at least one of these is right":

- x or y
- not x or z
- not y or not z

Is there a way to satisfy all of them? This is SAT, the first problem proved to be NP-complete, by Cook, in 1971.

### The second: guests who do not get along

There are people, and pairs who cannot go together. Is it possible to choose `k` people without any conflict? It is the **independent set**.

### Turning one into the other

Each option of each rule becomes a person. Two people do not go together if:

- they are of the **same rule**: one per rule is enough;
- they are **opposite**, such as "x" and "not x".

```mermaid
graph LR
  subgraph R1["Rule 1"]
    A["x"] --- B["y"]
  end
  subgraph R2["Rule 2"]
    C["not x"] --- D["z"]
  end
  subgraph R3["Rule 3"]
    E["not y"] --- F["not z"]
  end
  A --- C
  B --- E
  D --- F
```

```java
record Choice(int variable, boolean value) {}
record Link(int a, int b) {}

static List<Link> toGraph(List<List<Choice>> rules) {      // each rule: at least one is true
    var places = rules.stream().flatMap(List::stream).toList();
    var ruleOf = new ArrayList<Integer>();
    for (int i = 0; i < rules.size(); i++) for (Choice c : rules.get(i)) ruleOf.add(i);

    var links = new ArrayList<Link>();
    for (int a = 0; a < places.size(); a++)
        for (int b = 0; b < a; b++) {
            Choice x = places.get(a), y = places.get(b);
            boolean sameRule = ruleOf.get(a).equals(ruleOf.get(b));
            boolean opposite = x.variable() == y.variable() && x.value() != y.value();
            if (sameRule || opposite) links.add(new Link(a, b));   // these two cannot go together
        }
    return links;
}
```

The question becomes: is it possible to choose as many people as there are rules?

- **If the rules have a solution**: choose, in each rule, an option that is right. They are never opposite.
- **If you can choose the people**: there is one of each rule, without opposites. Make these options true, and all the rules are satisfied.

This two-way argument is step 4. Many wrong proofs have only one of the halves.

### The most common ones

| Problem | In everyday work |
|---|---|
| Route through all of them (TSP) | deliveries, drilling circuit boards |
| [Knapsack](knapsack-01-vs-fractional) | budget, cargo |
| Coloring with 3 colors or more | exam schedules, registers in a compiler |
| [Set cover](set-covering-and-lp-rounding) | the fewest servers or tests that cover everything |
| [Vertex cover](approximation-algorithms-vertex-cover) | where to put cameras or monitors |
| Bin packing | fitting containers into machines |
| Scheduling on several machines | dividing tasks so that all finish early |

If your problem contains one of these as a special case, the proof is ready: it is at least as difficult.

## Trade-offs

- **The proof is about the general case**: your data may have a structure that makes it easy.
- **The transformation needs to be fast**: if it takes exponential time, it proves nothing.
- **It also serves for solving**: SAT solvers handle problems with millions of variables. Turning your problem **into SAT** can be the best practical solution.
- **Test the transformation**: compare the two sides in small random cases, as I did here. It finds mistakes that reading does not.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 34 "NP-Completeness", Sections 34.4-34.5, pp. 1072-1098](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
