---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I started the official Redis image, wrote 1,870 keys and killed the process. When it returned, there were **zero**. This is not a defect: it is the default configuration. This lesson shows the two ways of saving to disk, what each one loses, and which to turn on.

## Use Cases

- Decide if your Redis can lose data.
- Configure the persistence before going to production.
- Understand a pause at the time of saving.

## Deep Dive

I ran everything with Redis 8.12.

```mermaid
flowchart LR
    W["write"] --> M[("memory")]
    M -->|"a photo, from time to time (RDB)"| R["dump.rdb"]
    M -->|"each write (AOF)"| F["appendonlydir"]
    R --> S["disk"]
    F --> S
    S -.-> N["starts again with the data"]
```

### What remains after killing the process

I wrote for 4 seconds, killed it with `docker kill`, and started again with the same volume:

| Configuration | Written | Remained |
|---|---|---|
| Default (only photos) | 1,870 | **0** |
| `appendonly yes` | 2,117 | 2,117 |
| `appendonly yes`, `appendfsync always` | 1,645 | 1,645 |

By default, the photo is only taken after 1 hour with 1 change, 5 minutes with 100, or 1 minute with 10,000. I did not reach any of them. A normal stop (`docker stop`) saves before leaving, and for this reason the problem stays hidden until the first real failure.

### Turn on the AOF

```ini
appendonly yes
appendfsync everysec
```

Each write goes to a file. `everysec` sends it to the disk once per second:

- the **process** dies: nothing was lost in my test, because the operating system already had the data;
- the **machine** loses energy: you can lose about 1 second.

### How much does it cost?

| | `SET` per second |
|---|---|
| Nothing saved | 185,000 |
| `everysec` | 192,000 |
| `always` | **43,000** |

`everysec` made no difference in this test. `always` waits for the disk at each group of writes: use it only if one second is unacceptable, and in this case think about whether Redis is the right place.

### And the photo (RDB)?

It is good for **backup**: one compact file, easy to copy. With 5 million keys (351 MB), it took 1 second and occupied 108 MB.

To take it, Redis makes a copy of the process (`fork`). In that instant it stops: 3.7 ms in my test. With tens of GB, this pause grows, and it also needs free memory, because everything that changes during the photo is duplicated.

Keep the two turned on: the AOF to not lose, the photo to copy elsewhere:

```bash
redis-cli BGSAVE
redis-cli LASTSAVE
```

### Two errors with Docker

- **Without a volume in `/data`,** everything is lost when removing the container, with any configuration.
- **Turning on the AOF by editing the file and restarting,** in a server that has data only in the photo, **started it with 0 keys** in my test. Turn it on while running, and only then write it in the file. This way the 3 keys remained:

```bash
redis-cli CONFIG SET appendonly yes
redis-cli CONFIG REWRITE
```

## Trade-offs

- **If it is only a cache, turn everything off** (`save ""`). It is simpler, and avoids the pauses.
- **A replica does not replace this.** A `FLUSHALL` arrives there too.
- **Test the return.** Kill the process in a test environment, and count the keys.

## Documentation Links

- Da Silva, Cassela, Nugraha, Yaramada, "Redis Essentials" (Packt Publishing, 2015) — Chapter 8, "Scaling Redis (Beyond a Single Instance)," section "Persistence" (RDB, AOF, RDB versus AOF), p. 141-146 — doc
- Josiah Carlson, "Redis in Action" (Manning, 2013) — Chapter 4, "Keeping data safe and ensuring performance," section 4.1 "Persistence options," p. 64-70 — doc
- [Redis Documentation — Redis persistence (RDB, AOF, Multi Part AOF, BACKUP command family)](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/) — doc
- [Redis Documentation — SAVE command](https://redis.io/docs/latest/commands/save/) — doc
- [Redis Documentation — BGSAVE command](https://redis.io/docs/latest/commands/bgsave/) — doc
- [Redis Documentation — BGREWRITEAOF command](https://redis.io/docs/latest/commands/bgrewriteaof/) — doc
- [Redis Documentation — Redis configuration (save, appendonly, appendfsync directives)](https://redis.io/docs/latest/operate/oss_and_stack/management/config/) — doc
- [antirez — "Redis persistence demystified"](http://oldblog.antirez.com/post/redis-persistence-demystified.html) — doc
