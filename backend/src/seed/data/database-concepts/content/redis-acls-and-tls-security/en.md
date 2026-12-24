---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I started the official Redis image without changing anything, and wrote on it from **another container, without a password**. This lesson closes this door, creates one user for each application, and turns on encryption.

## Use Cases

- Verify if your Redis is open to the network.
- Prevent an application from deleting the data of another.
- Encrypt the connection between servers.

## Deep Dive

I ran everything with Redis 8.12.

### Is yours open?

Redis has a `protected-mode`, which refuses connections from outside when there is no password. In the official Docker image, it comes **turned off**:

```text
CONFIG GET protected-mode
ACL LIST
```

If the second answer has `user default on nopass ~* &* +@all`, anyone who reaches the port can do everything, including reading and deleting. On the internet, robots look for open Redis servers all the time.

Close it in this order:

1. **Do not publish the port.** `-p 6379:6379` opens it on all the addresses of the machine. For local use, `-p 127.0.0.1:6379:6379`. Between containers, a Docker network is enough, without `-p`.
2. Put a password on the default user, or turn it off.
3. Create a user for each application.

### One user for each application

```text
ACL SETUSER shop on >a-long-password ~shop:* +@read +@write -@dangerous
ACL DRYRUN shop GET other:1
ACL LOG 10
```

It can read and write, only in the keys `shop:*`, and without the dangerous commands. I tested it:

| Command | Answer |
|---|---|
| `SET shop:1 a` | OK |
| `SET other:1 a` | `NOPERM No permissions to access a key` |
| `FLUSHALL` | `NOPERM ... no permissions to run the 'flushall' command` |
| `KEYS *` | `NOPERM` |
| `CONFIG GET maxmemory` | `NOPERM` |

`ACL DRYRUN` tests a permission without executing. `ACL LOG` shows who was refused, and is where you discover that an application needs one more command.

To only read some keys, use `%R~shop:*` in place of `~shop:*`.

### Do not lose the users

A user created by command disappears when Redis restarts. Keep them in a file, and put it in `redis.conf`:

```ini
aclfile /etc/redis/users.acl
```

After a change, `ACL SAVE` writes, and `ACL LOAD` reads again. The file keeps a hash of the password, and not the text. Even so, use long and random passwords: Redis is fast also for whoever tries to guess.

### Encryption

Without TLS, the password and the data travel in plain text.

```ini
port 0
tls-port 6379
tls-cert-file /etc/redis/redis.crt
tls-key-file /etc/redis/redis.key
tls-ca-cert-file /etc/redis/ca.crt
```

`port 0` turns off the port without encryption. By default, the client also needs to present a certificate; `tls-auth-clients no` removes this requirement, and only the password remains.

The replicas and the cluster have their own settings, `tls-replication yes` and `tls-cluster yes`. Without them, this traffic continues open.

## Trade-offs

- **The network comes first.** A password on an open port is only the second door.
- **TLS has a cost** in CPU for each new connection. With a connection pool, it is small.
- **`rename-command` is the old way** of hiding commands. Prefer the ACLs.

## Documentation Links

- Maxwell Dayvson Da Silva et al., "Redis Essentials" (Packt, 2015) — Chapter 7, "Security Techniques (Guard Your Data)," p. 131-140 — doc
- [Redis Documentation — ACL (rules, categories, selectors, external ACL files, Sentinel/replica user examples)](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/) — doc
- [Redis Documentation — TLS (build flags, tls-port, certificate directives, mutual TLS, cluster/replication TLS)](https://redis.io/docs/latest/operate/oss_and_stack/management/security/encryption/) — doc
- [Redis Documentation — ACL SETUSER command](https://redis.io/commands/acl-setuser/) — doc
- [Redis Documentation — AUTH command (username/password form)](https://redis.io/commands/auth/) — doc
- [Redis Documentation — ACL CAT command](https://redis.io/commands/acl-cat/) — doc
