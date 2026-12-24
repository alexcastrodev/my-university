---
version: 1.1
updatedAt: 2026-12-24
title: CAP Theorem
description: "I isolated one of three etcd nodes. It refused to write and to read, and the other two continued after about 1 second. What the CAP theorem really says, and the question to ask in place of choosing two letters."
difficulty: Beginner
readingTime: 5
tags:
  - Distributed Systems
  - Consistency Models
  - Fundamentals
  - Trade-offs
prerequisites:
  - Basic client-server networking
  - What a network partition is
  - Database replication basics
related:
  - PACELC Theorem
  - Consistent Hashing
  - Read/Write Splitting and CQRS-Lite
  - Eventual Consistency
---

## Overview

I had three etcd nodes and cut the network of one of them. On that node, writing failed and reading failed, although the machine was healthy and the data was on its disk. It preferred **not to answer** to risking a wrong answer.

This is the choice of the CAP theorem. When the network breaks between the copies of a piece of data, each copy has two paths: refuse, or answer with what it has.

I ran the test with etcd 3.5.

## The Three Letters

- **C, consistency**: every read sees the last write. It is not the C of ACID.
- **A, availability**: every node that is working answers, without an error.
- **P, partition tolerance**: the system continues when the network between the nodes breaks.

"Choose two of the three" is a bad summary. The network **will** break at some moment, and you do not choose that. The real choice is:

> When the network breaks, do I refuse or answer with data that may be old?

And while the network is good, you can have both.

## What I Saw

```mermaid
flowchart LR
    subgraph M["Majority"]
        B["Node 2"] --- C["Node 3"]
    end
    A["Node 1, isolated"] -.-x M
```

I wrote `old`, isolated node 1, and wrote `new` through the other side:

| Operation | Majority side | Isolated node |
|---|---|---|
| Write | worked | error, after 3 s of waiting |
| Normal read | `new` | error, after 3 s of waiting |
| Read accepting old data | `new` | **`old`** |

The isolated node was the leader. The other two chose a new one, and the first write worked again between 0.8 and 1.1 seconds later.

The last line is the other choice: with the option `serializable`, etcd answers with what it has. It answered, and the answer was old. The **same system** makes both choices, depending on the request.

## Which One to Use

| Data | When the network breaks |
|---|---|
| Account balance, last item in stock | refuse |
| Who is the leader, who has the lock | refuse |
| Number of likes, feed | answer with old data |
| Shopping cart | accept, and join the versions later |

Decide for each type of data, and not for the whole system. Cassandra and DynamoDB let you choose in each request.

If you accept writes on both sides, you need to say how to join them afterwards. "The last one wins" is simple and **loses** one of them.

## And When the Network Is Good

CAP says nothing about normal days, which are almost all of them. There is another choice there: **a quick answer or a recent answer**. To be sure of the last value, the node needs to ask the others, and this takes time.

This extension is called **PACELC**. In practice it weighs more than CAP: you pay for it in every request, and the network breaks a few times per year.

## Common Mistakes

- **"NoSQL is AP and SQL is CP."** It depends on the configuration. PostgreSQL with replicas answers old data in the replicas.
- **"My database is CA."** With one machine there is no network between copies, and the theorem does not apply. With more than one, it does not exist.
- **"Eventual consistency is random."** It is a promise: without new writes, all copies become equal.

## Trade-offs

- **Refusing** protects the data, and the user sees an error.
- **Answering** keeps the site working, and somebody has to deal with old or conflicting data.
- **With three nodes**, one can fail. With two, none: there is no majority without both.

## Interview Questions

- Why is "choose two of three" a bad summary?
- Why did an isolated node, healthy and with the data on disk, refuse a read?
- Give an example of data that should refuse and one that should answer.
- What does PACELC add?

## References

- Eric Brewer, ["CAP Twelve Years Later: How the 'Rules' Have Changed"](https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/) (InfoQ / IEEE Computer, 2012)
- Daniel Abadi, ["Problems with CAP, and Yahoo's Little Known NoSQL System"](http://dbmsmusings.blogspot.com/2010/04/problems-with-cap-and-yahoos-little.html) (DBMS Musings, 2010) — the post introducing PACELC
- [Wikipedia — CAP theorem](https://en.wikipedia.org/wiki/CAP_theorem) — overview and history, including the Gilbert & Lynch proof
- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781491903063/) (O'Reilly, 2017) — Chapter 9, "Consistency and Consensus"
