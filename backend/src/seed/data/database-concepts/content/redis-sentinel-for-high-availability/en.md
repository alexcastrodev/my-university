---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Sentinel watches a Redis and its replicas, and promotes one of them when the primary falls. In my test this took 6.5 seconds. But there was also a write that Redis confirmed with `OK`, and that **disappeared** afterwards. This lesson shows the two things, and the setting that reduces the loss.

## Use Cases

- Have automatic exchange without needing a cluster.
- Connect the application so that it finds the new primary.
- Know what you can lose in a failure.

## Deep Dive

I ran everything with Redis 8.12, with one primary, two replicas and three Sentinels.

```mermaid
flowchart TB
    S1["Sentinel 1"] --- S2["Sentinel 2"]
    S2 --- S3["Sentinel 3"]
    S1 --- S3
    S1 -.->|"watches"| P[("primary")]
    P -->|"copies"| R1[("replica 1")]
    P --> R2[("replica 2")]
    A["Application"] -->|"1"| S2
    A -->|"2"| P
```

### Configure

One file for each Sentinel:

```ini
sentinel monitor app 10.0.0.1 6379 2
sentinel down-after-milliseconds app 5000
sentinel failover-timeout app 60000
sentinel parallel-syncs app 1
```

The final `2` is how many need to agree that the primary fell. For the exchange, a majority is also necessary: with three Sentinels, two. Place them on **three different machines**. Verify with:

```bash
redis-cli -p 26379 SENTINEL CKQUORUM app
```

Sentinel writes in its own file, so it needs permission, and the file must be on a volume.

### The application asks the Sentinel

Never write the address of the primary in the application. It asks:

```text
SENTINEL GET-MASTER-ADDR-BY-NAME app
```

The libraries do this: you give the list of Sentinels and the name `app`. In Spring, `spring.data.redis.sentinel.master` and `spring.data.redis.sentinel.nodes`.

### The primary dies

With a program writing all the time, I killed the primary. It went **6.5 seconds** without writing: 5 of waiting (`down-after-milliseconds`), and the rest of voting and promotion. The default is 30 seconds. A very low value causes exchanges because of any pause.

### The primary is isolated

This one is worse. I cut the network of the primary, and wrote on it from the inside:

| Moment | Isolated primary |
|---|---|
| 1 s after the cut | `SET` answers OK |
| 6 s | `SET` answers OK |
| 14 s | `SET` answers OK, and there is already **another primary** |
| network returns | becomes a replica, and copies everything from the new one |
| the key written at the beginning | **disappeared** |

A client that stayed on that side received `OK` for data that no longer exists.

### Reduce the window

```ini
min-replicas-to-write 1
min-replicas-max-lag 3
```

The primary only accepts writes if at least one replica gave a sign in the last 3 seconds. With this, in the same test:

```text
NOREPLICAS Not enough good replicas to write.
```

The write after 1 second was still accepted, and one like this is lost. The one after 6 seconds was refused. The window went from "until someone notices" to **about 3 seconds**. By default, this comes turned off.

The price: with all the replicas stopped, the primary also stops accepting writes.

### Sentinel or cluster?

| | Sentinel | Cluster |
|---|---|---|
| Data on one server | yes | divided |
| Commands with several keys | without limits | only on the same slot |
| Minimum of machines | 3 | 6 servers, or 3 machines with 2 each |

If the data fits in one machine, use Sentinel.

## Trade-offs

- **It never guarantees zero loss.** If a confirmed write cannot disappear, use a relational database.
- **With containers, be careful with the addresses.** If the IP changes, Sentinel loses the server. Use fixed names or IPs.
- **In a managed service, this usually comes ready.**

## Documentation Links

- [Vinicius Da Silva, Henrique Cassela, Adhitya Rachman Nugraha, Naga Venkata Sudheer Yaramada, "Redis Essentials" (Packt Publishing, 2015) — Chapter 9, "Redis Cluster and Redis Sentinel (Collective Intelligence)", section "Redis Sentinel", p. 169-176](https://www.packtpub.com/product/redis-essentials/9781784392503) — doc
- [Redis Documentation — High availability with Redis Sentinel](https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/) — doc
- [Redis Documentation — Sentinel clients guidelines](https://redis.io/docs/latest/develop/reference/sentinel-clients) — doc
- [Redis Documentation — Scale with Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/) — doc
