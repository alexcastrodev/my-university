---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Two servers with a copy of the data seem enough. But if they stop seeing each other, which one is right? Neither can know. This lesson shows why the number needs to be odd, where to put each one, and what happens to the database when the votes are missing.

## Use Cases

- Choose how many servers to have.
- Divide them between zones or data centers.
- Save money with a small server that only votes.

## Deep Dive

I tested with three PostgreSQL 17, Patroni and three etcd.

### Why two are not enough

With two, "the other fell" and "the network between us fell" look the same. If the replica takes over by itself, there may be two primaries. If it does not, there is no automatic exchange. A third vote solves it: whoever has 2 of 3 decides.

| Votes | Majority | Can lose |
|---|---|---|
| 2 | 2 | **0** |
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |

Four are not better than three: they cost more, and can also lose only one.

### The one who votes does not need to have the data

```mermaid
flowchart TB
    subgraph Z1 ["Zone A"]
        P["PostgreSQL primary<br/>etcd 1"]
    end
    subgraph Z2 ["Zone B"]
        R1["PostgreSQL replica<br/>etcd 2"]
    end
    subgraph Z3 ["Zone C"]
        W["only etcd 3"]
    end
    P -->|WAL| R1
    P -.-|etcd| W
    R1 -.-|etcd| W
```

The third can be a very small machine, only with etcd. You need three places for the **votes**, and at least two for the **data**.

### Place them by what can fail together

The question is not "how many?", but "what falls together?".

- **The same physical machine:** two virtual machines on it are one.
- **The same zone:** energy and network fall for everyone.
- **Two data centers, votes 2 + 1:** if the one with 2 falls, the other does not have a majority. The third place needs to be really independent.

### When the votes are missing, the writes stop

I turned off 2 of the 3 etcd, with all the PostgreSQL healthy. In less than 20 seconds, **the three became read-only**. This is intentional: without a majority, the primary cannot be sure that it is still the primary.

So etcd is as important as the database. Give it a fast disk, monitor it, and never update two at the same time. If you prefer to continue writing in this case, Patroni has the `failsafe_mode`, which requires the primary to reach **all** the members.

### How many copies of the data?

| | When |
|---|---|
| 1 server + backup | internal system, can stop for hours |
| 2 with data + 1 vote | a common choice; resists the loss of one |
| 3 with data | a synchronous copy that continues to exist during a maintenance |
| 1 more, far away | loss of an entire region, with manual exchange |

The backup stays in another place, in any of the lines.

## Trade-offs

- **More servers are more things that break.** Three well watched are worth more than seven forgotten.
- **Between distant cities, each vote takes longer.** Keep the votes in the same region, and send only a copy to far away.
- **In a managed service, this choice already comes done** with the "Multi-AZ" option.

## Documentation Links

- [PostgreSQL 12 High Availability Cookbook, 3rd Edition (Packt, 2020) — Chapter 1: "Architectural Considerations", recipes "Picking redundant copies" and "Selecting locations", p. 15-21](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) — doc
- [PostgreSQL Documentation — Synchronous Replication](https://www.postgresql.org/docs/current/runtime-config-replication.html) — doc
- [PostgreSQL Documentation — High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/warm-standby.html) — doc
- [Patroni Documentation — Architecture and DCS-based quorum](https://patroni.readthedocs.io/en/latest/) — doc
