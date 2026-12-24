---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Doctors choose hospitals, and hospitals choose doctors. Each one has a list of preferences. How do you form pairs so that nobody wants to undo them?

The algorithm of Gale and Shapley, from 1962, always finds an answer. But it hides a surprise. With 1,000 doctors and 1,000 hospitals, one position each, and random preferences, in Java 25:

| Side | Position of the partner in the list, on average |
|---|---|
| Who asks | **7th** |
| Who waits to be asked | 143rd |

The rules look the same for both. The result is not.

This lesson shows what "stable" means, the algorithm, and what to do about this difference.

## Use Cases

- Placing doctors in hospitals, or students in schools.
- Choosing which server attends each group of users, when both have preferences.
- Any market of pairs without prices.

## Deep Dive

### What "stable" means

A pair is a problem if two people who are **not** together prefer each other to their current partners. They would leave together, and the arrangement would fall apart.

Stable means that no such pair exists. It does not mean that everyone is happy.

| | 1st choice | 2nd choice |
|---|---|---|
| Ana | North | South |
| Beto | North | South |
| North | Beto | Ana |
| South | Beto | Ana |

Ana with North and Beto with South is **not** stable: Beto prefers North, and North prefers Beto. The stable one is Beto with North and Ana with South.

### The algorithm

1. Each free doctor asks the best hospital they have not asked yet.
2. The hospital stays with the best one so far, **provisionally**, and refuses the other.
3. The one refused is free again, and continues down their list.
4. It ends when nobody is free.

```java
static int[] match(int[][] prefers, int[][] rank) {   // rank[b][a]: position of a in b's list
    int n = prefers.length;
    int[] partnerOfB = new int[n], next = new int[n];
    Arrays.fill(partnerOfB, -1);
    var free = new ArrayDeque<Integer>();
    for (int a = 0; a < n; a++) free.add(a);
    while (!free.isEmpty()) {
        int a = free.remove();
        int b = prefers[a][next[a]++];                // the best one a has not asked yet
        int current = partnerOfB[b];
        if (current == -1) partnerOfB[b] = a;
        else if (rank[b][a] < rank[b][current]) { partnerOfB[b] = a; free.add(current); }
        else free.add(a);
    }
    return partnerOfB;
}
```

The `rank` table says immediately which one the hospital prefers. Without it, each comparison would walk through a list.

### Why it always works

**It ends**: nobody asks the same one twice, so there are at most n² requests.

**It is stable**: suppose Ana prefers North to her current partner. Then she already asked North, and was refused or exchanged for someone better. A hospital only changes for the better. So North prefers who it has.

### Who asks wins

A result that can be proved: each one who asks gets the **best** partner possible among all the stable arrangements. And each one who waits, the **worst**.

| On each side | Who asks | Who waits |
|---|---|---|
| 100 | 4.9 | 20.1 |
| 1,000 | 7.1 | 143.5 |
| 4,000 | 7.8 | 512.9 |

With more people, the difference grows. That is why who asks is a decision about **who the system favors**, and not a technical detail. In the United States, the program that places doctors changed in the 1990s, and today the doctors are the ones who ask.

There is another effect: for the side that asks, lying about the list does not help. For the side that waits, sometimes it does.

## Trade-offs

- **Stable is not the best total**: if you want the lowest sum of costs, it is another problem, [assignment](bipartite-matching-and-assignment-problem).
- **More than one position**: a hospital with 10 positions keeps the 10 best so far. The idea is the same.
- **Incomplete lists**: if someone does not accept certain partners, some may be left without a pair.
- **A single group**: to form pairs of roommates, everyone in the same list, a stable answer may **not exist**.
- **Couples**: two doctors who want the same city break the guarantee. Real programs need extra rules.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 25.2 "The stable-marriage problem", pp. 716-723](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
