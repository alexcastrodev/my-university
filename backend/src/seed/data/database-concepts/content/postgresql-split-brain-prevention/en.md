---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Two servers accepting writes at the same time is called split brain. Each one receives some of the orders, and there is no automatic way to join them later. This lesson provokes the situation twice, without and with protection, and shows the measured times.

## Use Cases

- Understand why promoting a replica by hand is dangerous.
- Verify if your cluster isolates the old primary.
- Know what to do if it has already happened.

## Deep Dive

I tested with PostgreSQL 17.

### Without protection

I promoted the replica with `pg_promote()`, with the primary still turned on. It took 100 ms, and **both accepted writes**. The row that I wrote on the old one never arrived at the new one. No error, on any side.

The same happens when the old server returns by itself after a failure: it does not know that it was replaced.

### With Patroni

I cut the network of the primary, and tried to write on it from the inside, at regular intervals:

| Time after the cut | Isolated p1 | The other side |
|---|---|---|
| 5 s | accepts writes | still waits |
| 15 s | accepts writes | still waits |
| 25 s | **no longer accepts** | still waits |
| 35 s | does not accept | **p2 is the primary** |

In none of the checks did the two accept at the same time. The order is what protects: first the old one stops, and only then does the new one begin.

```mermaid
sequenceDiagram
    participant P1 as p1 (primary)
    participant E as etcd
    participant P2 as p2

    P1-xE: network cut
    P1->>P1: tries to renew the key
    P1->>P1: does not succeed: stops accepting writes
    E->>E: the key expires (30 s)
    P2->>E: takes the key and is promoted
```

When the network returned, p1 came back as a replica, by itself.

Notice the 15 seconds in which p1 still accepted writes. They were confirmed, and may not have reached any replica. To not lose them, turn on `synchronous_mode`: the primary only confirms with a copy on another server.

### And if Patroni itself freezes?

If the process stops, nobody turns off PostgreSQL. For this there is the **watchdog**: a Linux device that restarts the machine if it is not notified regularly.

```yaml
watchdog:
  mode: required
  device: /dev/watchdog
  safety_margin: 5
```

With `required`, a server without a watchdog cannot be primary. It is the equivalent of "turn off the other one's power" (STONITH) of older clusters.

### Rules without a tool

If you promote by hand:

1. **Turn off the old one first,** and confirm. If you cannot reach it, cut the network or the disk through the provider's panel.
2. Disable the automatic start: `systemctl disable postgresql`.
3. Only then promote.
4. Bring the old one back only as a replica, with `pg_rewind`.

With Patroni, also disable the PostgreSQL service of the system: only Patroni can start it.

### If it has already happened

Stop the writes on **both**. Copy the two before anything. Choose one as correct, and look for the different rows on the other, by the creation date and the ids. They need to be reinserted by hand, with someone from the business. `pg_rewind` **deletes** these rows: do not run it before copying.

## Trade-offs

- **The protection costs time.** Reducing the `ttl` accelerates the exchange, but a slow network can cause exchanges without need.
- **Preferring to stop is a choice.** For money and stock, it is the right one.
- **Test by cutting the network,** and not only by turning off the server. They are different failures.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 1, "Architectural Considerations", recipe "Preventing split brain", p. 31-33 — doc
- [PostgreSQL Documentation — High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/warm-standby.html) — doc
- [Patroni Documentation — Watchdog (automated self-fencing)](https://patroni.readthedocs.io/en/latest/watchdog.html) — doc
- [Patroni Documentation — FAQ (Postgres must be managed exclusively by Patroni)](https://patroni.readthedocs.io/en/latest/faq.html) — doc
- [ClusterLabs PAF — Fencing (PDU/STONITH vs. watchdog fencing in Pacemaker)](https://clusterlabs.github.io/PAF/fencing.html) — doc
