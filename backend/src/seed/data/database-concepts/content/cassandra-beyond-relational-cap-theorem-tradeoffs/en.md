---
version: 1.1
updatedAt: 2026-12-24
---

## Objective

When the data is in several servers and the network between them fails, you need to choose: refuse requests, or answer with something that may be old. This is the CAP theorem. This lesson explains it without mystery, and shows that in Cassandra the choice is made in each request.

## Use Cases

- Understand what "eventual consistency" costs in practice.
- Choose a database by what happens in the failure.
- Answer the question about CAP in an interview.

## Deep Dive

I ran the examples with Cassandra 5.0 and three nodes.

### Why leave one server

First, exhaust the simple: indexes, a cache, a larger machine, a copy only for reading. They solve most cases. What they do not solve is **writing** more than one machine supports, or continuing to write when it falls. From there, the data goes to several servers, and the problem of this lesson begins.

### The theorem

```mermaid
flowchart LR
    F{"The network between<br/>the nodes failed"} -->|"keep consistency"| C["Refuse requests on<br/>the smaller side"]
    F -->|"keep availability"| A["Answer everything, and<br/>fix the differences later"]
```

- **C**, consistency: every reading sees the last write.
- **A**, availability: every node alive answers.
- **P**, tolerance to a network failure between the nodes.

It is common to read "choose two of three". It is not quite this: the network **will** fail, so P is not a choice. The question is what to do **during** the failure: C or A.

### In Cassandra, you choose per request

With three copies and two nodes down:

| Request | Result | Choice |
|---|---|---|
| Write with `QUORUM` | error: `Cannot achieve consistency level` | C |
| Write with `ONE` | accepted, in one copy | A |

The same database, the same second. For the balance of a customer, the error is better. For a measurement of temperature, accepting is better.

### The price of availability

I wrote with one node down, and it came back without the write. Reading only from it (`ONE`):

| | Found the data |
|---|---|
| Before | **1 of 8 times** |
| After one reading with `QUORUM` | 8 of 8 |

The reading with majority noticed the difference, and corrected it. It is this that "eventual" means: it will be right, and until then it depends on whom you ask.

### And without a failure?

Even with everything working, there is an exchange: waiting for more copies is slower. This is the PACELC, an extension of CAP: **if** there is a failure, A or C; **else**, speed or consistency. It is the exchange that you make every day.

### Others

| | In the failure of the network |
|---|---|
| Cassandra, DynamoDB (common reading) | answers |
| MongoDB, PostgreSQL with a replica, etcd | the side without majority refuses writes |

## Trade-offs

- **CAP does not speak of transactions,** nor of speed. "Consistency" here is not the C of ACID.
- **Eventual requires work of the screen:** after saving, show the value that the user sent, and do not read it again from any copy.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 1, "Beyond Relational Databases" ("What's Wrong with Relational Databases?" through "The Rise of NoSQL")](https://www.oreilly.com/library/view/cassandra-the-definitive/9781098115159/) — doc
- [Apache Cassandra Documentation — Guarantees (CAP theorem, Cassandra as AP, eventual consistency)](https://cassandra.apache.org/doc/latest/cassandra/architecture/guarantees.html) — doc
- [Seth Gilbert and Nancy Lynch, "Brewer's Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services" (ACM SIGACT News, 2002)](https://www.comp.nus.edu.sg/~gilbert/pubs/BrewersConjecture-SigAct.pdf) — doc
- [Eric Brewer, "CAP Twelve Years Later: How the 'Rules' Have Changed" (IEEE Computer, 2012)](https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/) — doc
- [Daniel Abadi, "Consistency Tradeoffs in Modern Distributed Database System Design" (PACELC, IEEE Computer, 2012)](https://www.cs.umd.edu/~abadi/papers/abadi-pacelc.pdf) — doc
