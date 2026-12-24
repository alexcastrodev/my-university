---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

When the data does not fit in one machine, Redis Cluster divides the keys among several. The price is that commands with several keys only work if they are on the same server. This lesson assembles a cluster of six, brings down servers, and shows when **everything** stops because of a part.

## Use Cases

- Discover if you really need a cluster.
- Choose the names of the keys so that they stay together.
- Know what happens when a server falls.

## Deep Dive

I ran everything with Redis 8.12, with three primaries and three replicas.

### 16,384 drawers

Each key goes to a drawer (slot), calculated by its name. Each primary takes care of a part of the drawers. Change the names and see where they go:

```viz
type: formula
capacity = 16384
slot = redisClusterSlot(item)
---
session:alice
{user1000}.profile
{user1000}.orders
cart:9981
foo
leaderboard:global
```

The part between `{ }` is the only one that counts. So `{user:7}:cart` and `{user:7}:orders` stay together, and `user:7:cart` goes to another place.

### What changes in your code

| Command | Answer |
|---|---|
| `GET a` on the wrong server | `MOVED 15495 172.27.0.4:6379` |
| `MSET a 1 b 2` | `CROSSSLOT Keys in request don't hash to the same slot` |
| `MSET {u7}:a 1 {u7}:b 2` | OK |

The first is resolved by the library, in cluster mode: it learns the address and goes to the right place. The second is with you. It is valid for `MULTI`, scripts and operations between sets.

Do not put everything in the same `{ }`: everything would go to only one server, and you would have a cluster of one.

### Create

```bash
redis-cli --cluster create 10.0.0.1:6379 10.0.0.2:6379 10.0.0.3:6379 \
  10.0.0.4:6379 10.0.0.5:6379 10.0.0.6:6379 --cluster-replicas 1
redis-cli --cluster check 10.0.0.1:6379
```

Since version 8.4, Redis **refuses to start** in cluster mode if the internal port, by which the servers talk, is not protected. The best way out is `tls-cluster yes`, with certificates. If a firewall already closes this port to the outside, the message itself indicates `cluster-bus-port-protected-mode no`.

### A server falls

I killed a primary, with a program writing on it all the time. It went **8.1 seconds** without writing in that part, and the replica took over by itself. This was with `cluster-node-timeout 5000`; the default is 15,000, and it takes longer.

### A primary and its replica fall

The other servers were healthy, and even so:

```text
CLUSTERDOWN The cluster is down
```

**All** the keys stopped, even those on healthy servers. This is the default, `cluster-require-full-coverage yes`. For a cache, change it to `no`: the rest continues, and only the missing part gives an error.

And never put a primary and its replica on the same machine.

### Do you really need it?

| Problem | Try first |
|---|---|
| Not enough memory | deadlines, compact format, a larger machine |
| Many reads | replicas |
| Not stopping in a failure | Sentinel, simpler (see `redis-sentinel-for-high-availability`) |
| Many writes, or hundreds of GB | **cluster** |

## Trade-offs

- **Replication is asynchronous.** An exchange can lose the last confirmed writes.
- **One very accessed key does not divide.** It stays on a single server, whatever the size of the cluster.
- **Moving drawers is done with everything working,** but do it outside the peak. `redis-cli --cluster reshard` takes care of it.

## Documentation Links

- [Vinicius Da Silva, Henrique Cassela, Adhitya Rachman Nugraha, Naga Venkata Sudheer Yaramada, "Redis Essentials" (Packt Publishing, 2015) — Chapter 8, "Scaling Redis (Beyond a Single Instance)", Partitioning through Automatic sharding with twemproxy, p. 148-168; Chapter 9, "Redis Cluster and Redis Sentinel", full chapter, p. 169-196](https://www.packtpub.com/product/redis-essentials/9781784392503) — doc
- [Redis Documentation — Scale with Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/) — doc
- [Redis Documentation — Redis Cluster specification (hash slots, hash tags, CRC16)](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/) — doc
- [Redis Documentation — High availability with Redis Sentinel](https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/) — doc
- [Redis Documentation — `redis-cli` cluster management mode](https://redis.io/docs/latest/develop/tools/cli/) — doc
