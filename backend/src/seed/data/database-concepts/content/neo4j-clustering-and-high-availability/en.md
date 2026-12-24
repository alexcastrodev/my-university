---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

With a single Neo4j, if the machine stops, everything stops. A group solves this, but there is a detail before anything: it only exists in the **paid** edition. This lesson shows how the group works today, what it guarantees when a server falls, and what to do in the free one.

## Use Cases

- Plan a Neo4j that cannot stop.
- Understand why a reading did not see a recent write.
- Choose between a group, a managed service and a single server.

## Deep Dive

The behavior of the group comes from the Neo4j documentation: it requires a paid license, and I did not test it. The limits of the free edition I tested, on version 2026.11.

### Two roles

```mermaid
flowchart LR
    A["Application<br/>neo4j://"] -->|"writes"| L["Primary, leader"]
    A -->|"reads"| S1["Secondary"]
    A -->|"reads"| S2["Secondary"]
    L -->|"waits for the majority"| P1["Primary"]
    L -->|"waits for the majority"| P2["Primary"]
    L -.->|"sends later"| S1
    L -.->|"sends later"| S2
```

- **Primary:** votes and confirms the writes. One of them is the leader.
- **Secondary:** a copy for reading. It does not vote, and can be a little behind.

A write is only confirmed when the majority of the primaries has it:

| Primaries | Can lose |
|---|---|
| 1 | 0 |
| 3 | 1 |
| 5 | 2 |

If the majority disappears, the database becomes read-only, instead of accepting writes that could be lost. When the leader falls, the others choose a new one by themselves. It is the same algorithm as in etcd, Raft.

The roles are per database, and not per machine:

```cypher
CREATE DATABASE sales TOPOLOGY 3 PRIMARIES 2 SECONDARIES;
```

### The application

Use the address `neo4j://`, and not `bolt://`. The first knows the group: sends writes to the leader and readings to the secondaries. The second talks to one server only, and the writes fail if it is not the leader.

Say what each operation does, and use the functions that repeat by themselves:

```python
with driver.session(database="sales") as session:
    session.execute_write(lambda tx: tx.run(
        "MERGE (u:User {email: $email})", email="ana@example.com").consume())
    count = session.execute_read(lambda tx: tx.run(
        "MATCH (u:User) RETURN count(u) AS n").single()["n"])
```

The function can run twice, if the leader changes in the middle. Do not send e-mails inside it.

### Read what you just wrote

A secondary may be late. The solution is the *bookmark*: a marker of the last write, that the reading carries, and the server waits until it gets there.

Within the same session it is automatic, as in the example above. Between two different sessions, or two services, you need to pass it on (`session.last_bookmarks()`).

### In the free edition

| I tried | Result |
|---|---|
| `CREATE DATABASE x` | `Unsupported administration command` |
| `CREATE ROLE x` | `Unsupported administration command` |
| Rule that requires a property | `requires Neo4j Enterprise Edition` |

There is no group, nor backup with the database on. What remains:

```bash
neo4j stop
neo4j-admin database dump neo4j --to-path=/backups
neo4j start
```

Do it every night, take the file to another machine, and practice with `neo4j-admin database load`. For many systems, minutes stopped per night are acceptable, and simpler than a group.

### What changed

Books from before 2018 speak of *master* and *slave*, a mode in which the copies also accepted writes. It was removed in version 4. *Core* and *read replica*, from version 4, are today *primary* and *secondary*.

## Trade-offs

- **A group is for not stopping, and to read more.** It does not make writes faster: all of them go through the leader.
- **AuraDB**, the managed service, takes care of the group for you. Compare its price with that of the license, three machines and someone to operate them.

## Documentation Links

- [Luc Perkins, Eric Redmond, and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018) — Chapter 6, "Neo4J", Day 3: "Distributed High Availability", p. 202-207](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) — doc
- [Neo4j Operations Manual — Introduction: Neo4j clustering architecture](https://neo4j.com/docs/operations-manual/current/clustering/introduction/) — doc
- [Neo4j Operations Manual — Leadership, routing, and load balancing](https://neo4j.com/docs/operations-manual/current/clustering/setup/routing/) — doc
- [Neo4j Knowledge Base — Comparing HA and Causal Clusters](https://neo4j.com/developer/kb/comparing-ha-vs-causal-clusters/) — doc
- [Neo4j — FAQ: Neo4j Enterprise Edition Is Moving to an Open Core Licensing Model](https://neo4j.com/open-core-and-neo4j/) — doc
