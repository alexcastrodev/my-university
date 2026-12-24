---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In 2024 Redis stopped being free software, and part of the community created **Valkey**. In 2025 Redis went back to having a free license, but a different one. This lesson summarizes what changed, and tests what matters in practice: can you change from one to the other? The answer depends on the version you have today.

## Use Cases

- Choose between Redis and Valkey for a new project.
- Know if the license affects your company.
- Plan a change between the two without losing data.

## Deep Dive

I tested with Redis 8.12 and Valkey 9.2.

### What happened

| Date | Event |
|---|---|
| 2009 to 2024 | Redis with the BSD license, without practical restrictions |
| March 20, 2024 | from version 7.4, RSALv2 or SSPLv1: not considered open source |
| March 28, 2024 | the Linux Foundation launches Valkey, from Redis 7.2.4, with BSD |
| May 1, 2025 | Redis 8 adds AGPLv3 as a third option |

### Does the license affect you?

| You | Redis 8 | Valkey |
|---|---|---|
| Use it inside your application | no problem, in general | no problem |
| Sell Redis as a service | read the three licenses with a lawyer | free |
| Modify Redis and offer it through the network | AGPL requires publishing the changes | free |
| Company that prohibits AGPL | you need to choose another of the options | free |

This is a summary, and not legal advice.

### Can you change from one to the other?

I saved data in one, and opened the same file in the other:

| From | To | Result |
|---|---|---|
| Redis 7.2 | Valkey 9 | **works** |
| Redis 7.2 | Redis 8 | **works** |
| Redis 8 | Valkey 9 | does not start: `Fatal error loading the DB` |
| Valkey 9 | Redis 8 | does not start: `Fatal error loading the DB` |

Connecting Valkey as a replica of Redis 8 did not work either, nor did `MIGRATE`: `DUMP payload version or checksum are wrong`.

**Going from 7.2 to one of the two is easy. After that, changing sides requires copying key by key**, with a program that reads the values with normal commands and writes them on the other side.

### What each one has

The basic commands are the same, and the client libraries usually work with both. I verified the newest ones on Valkey 9.2:

| | Redis 8.12 | Valkey 9.2 |
|---|---|---|
| `SET ... IFEQ`, `HEXPIRE`, `XACKDEL` | yes | yes |
| JSON (`JSON.SET`) | included | not in the base image |
| Vectors (`VADD`) | included | no |

In Valkey, JSON, search and Bloom filters are separate modules.

### How to choose

- **You use a cloud service:** see what it offers, and compare the prices. AWS and Google have Valkey.
- **You need JSON, search or vectors ready:** Redis 8.
- **You want only cache, queues and counters,** or the simplest license: Valkey.
- **You are on Redis 7.2 or earlier:** choose calmly, but **before** updating. This is the last point where both paths are open.

## Trade-offs

- **The two move apart at each version.** If you may want to change, use only the common commands.
- **Pin the complete version of the image.** `redis:latest` can cross the point of no return by itself.
- **Make a backup before any change,** and test opening it on the other side.

## Documentation Links

- [Redis Blog — Redis Adopts Dual Source-Available Licensing (March 20, 2024)](https://redis.io/blog/redis-adopts-dual-source-available-licensing/) — doc
- [Redis Blog — Redis is now available under the AGPLv3 open source license (May 1, 2025)](https://redis.io/blog/agplv3/) — doc
- [Redis — Licenses overview](https://redis.io/legal/licenses/) — doc
- [Linux Foundation Press Release — Linux Foundation Launches Open Source Valkey Community (March 28, 2024)](https://www.linuxfoundation.org/press/linux-foundation-launches-open-source-valkey-community) — doc
- [Valkey GitHub — GOVERNANCE.md](https://github.com/valkey-io/valkey/blob/unstable/GOVERNANCE.md) — doc
- [Valkey — official site](https://valkey.io/) — doc
- [TechCrunch — Why AWS, Google and Oracle are backing the Valkey Redis fork](https://techcrunch.com/2024/03/31/why-aws-google-and-oracle-are-backing-the-valkey-redis-fork/) — doc
