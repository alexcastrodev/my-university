---
version: 1.0
updatedAt: 2026-12-23
title: "CRDTs: Counters and Sets That Merge"
description: "Replicas that accept writes without talking to each other and still reach the same state. A counter and a set built in a few lines and tested in 2,000 random rounds, plus the two things they do not give: business rules and free deletion."
difficulty: Advanced
readingTime: 8
tags:
  - Replication
  - Consistency
  - Offline
  - Distributed Systems
prerequisites:
  - label: "Multi-Leader and Leaderless Replication"
    slug: multi-leader-and-leaderless-replication
related:
  - label: "CAP Theorem"
    slug: cap-theorem
  - label: "Logical Clocks and Ordered ID Generation"
    slug: logical-clocks-and-ordered-ids
  - label: "Designing a File Storage and Sync Service"
    slug: designing-a-file-storage-and-sync-service
---

## Overview

Two people edit the same data without a connection, and later synchronize. Who wins? A **CRDT** (conflict-free replicated data type) is a structure designed so that the question does not exist: any replica accepts writes without asking the others, and the ones that received the same updates always reach the same state.

The lesson `multi-leader-and-leaderless-replication` presents CRDTs among the ways of solving conflicts. Here we build two of them, and see where they do not help.

## The Problem: the Last One Wins

A counter is at 10. Three replicas, without communication, add 1 each. Synchronizing by the most recent write (last write wins):

```
replica A: 11    replica B: 11    replica C: 11    ->  11
```

Two increments disappeared, without an error. The correct answer is 13.

## The Rule That Makes It Work

Shapiro and colleagues showed in 2011 that it is enough for the function that joins two states to have three properties:

| Property | In practice |
|---|---|
| commutative | the order of the messages does not matter |
| associative | joining in groups does not matter |
| idempotent | receiving the same message twice does not matter |

The maximum of two numbers has the three. The sum does not have the last one. With them, the network can delay, reorder and repeat: a queue with "at least once" delivery is enough.

## A Counter

Each replica only changes **its own** line, and joining is taking the maximum of each line:

```python
class Counter:
    def __init__(self, me):
        self.me, self.plus, self.minus = me, {}, {}

    def add(self, n):
        side = self.plus if n > 0 else self.minus
        side[self.me] = side.get(self.me, 0) + abs(n)

    def value(self):
        return sum(self.plus.values()) - sum(self.minus.values())

    def merge(self, other):
        for mine, theirs in ((self.plus, other.plus), (self.minus, other.minus)):
            for replica, n in theirs.items():
                mine[replica] = max(mine.get(replica, 0), n)
```

The same three increments now give 13. The two dictionaries exist because the maximum only works with numbers that never decrease, so the subtractions are counted separately.

## A Set in Which You Can Remove

The phone removes "milk" from the list. At the same time, the laptop, still without knowing, adds "milk" again. In an **OR-Set** (observed-remove set), each addition receives a unique tag, and removing erases only the tags that the replica **has seen**:

```python
class ORSet:
    def __init__(self, me):
        self.me, self.n, self.added, self.removed = me, 0, set(), set()

    def add(self, x):
        self.n += 1
        self.added.add((x, self.me, self.n))

    def remove(self, x):
        self.removed |= {t for t in self.added if t[0] == x}

    def items(self):
        return {t[0] for t in self.added - self.removed}

    def merge(self, other):
        self.added |= other.added
        self.removed |= other.removed
```

After synchronizing, both have "milk": the phone did not know the laptop's tag, so it did not remove it. The addition wins, on both sides, always.

### Checking the convergence

With 3 replicas, 30 random operations and synchronizations in random order, some repeated, in 2,000 rounds: **0 divergences** in the counter and in the set. Do this test with every CRDT you write. It is short, and finds an error in the `merge` immediately.

## What They Do Not Solve

There is 1 unit in stock. Two offline stores sell it, each with a correct counter. After synchronizing:

```
stock = -1
```

The replicas agree perfectly on an impossible value. A CRDT guarantees **convergence**, not **business rules**. "It cannot be negative", "the name must be unique" and "only one can win" require coordination before accepting: a transaction, a lock, or a reservation of quotas per store.

The other case: the result can be correct for the structure and strange for a person. Two people rewrite the same sentence, and the text ends up with both versions.

## The Price: What Was Erased Still Occupies Space

Adding and removing the same item 10,000 times in the set above:

```
visible items: 0     stored tags: 20,000
```

To refuse something that was already removed, it is necessary to remember it. Real libraries compress this with version vectors, but cleaning completely requires knowing that all the replicas have already seen the removal, and that one phone turned off for a year is a replica.

## When to Use

- **Offline applications and collaborative editing.** Use a ready library: Yjs or Automerge. Text is much more difficult than a set.
- **Counters and presence in several regions.** Likes, views, who is online.
- **Databases that already offer them.** Redis Enterprise in active-active mode and Riak have counters and sets of this type.

If there is one database and everyone is online, `UPDATE ... SET n = n + 1` solves it.

## Trade-offs

- **Availability instead of immediate agreement.** Each replica always answers, and may answer with an old value.
- **Metadata.** Tags and counters per replica occupy more than the data itself in small sets.
- **The rule is chosen when designing.** "The addition wins" is a product decision. For a list of blocked users, the correct one would be the opposite.
- **A new replica needs its own identity.** If two use the same identifier (a restored backup, for example), the counter loses increments.

## Interview Questions

- Why does joining two counters by sum fail if the message is delivered twice?
- A shopping cart is an OR-Set. The user removes an item on the phone and it reappears. How can this happen, and is it an error?
- How would you sell the last 100 tickets in three regions without a call between regions on each sale?
- What makes it difficult to erase the old tags?

## References

- [Shapiro, Preguiça, Baquero and Zawirski, "Conflict-Free Replicated Data Types", SSS 2011](https://doi.org/10.1007/978-3-642-24550-3_29)
- [CRDT.tech: papers, implementations and resources](https://crdt.tech/)
