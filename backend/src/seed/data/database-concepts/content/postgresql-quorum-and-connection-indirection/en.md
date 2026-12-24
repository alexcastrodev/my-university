---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The primary fell, and the replica took over in seconds. The application continued down for an hour, because the address of the old one was written in the configuration. This lesson takes care of the two halves: who decides the new primary, and how the application finds it.

## Use Cases

- Make the application find the new primary by itself.
- Choose between a connection string with several servers, a proxy and a virtual IP.
- Avoid a reconnection problem after the exchange.

## Deep Dive

I tested with three PostgreSQL 17 and Patroni.

### Who decides

The servers do not vote by opinion. In etcd there is a key, "the primary is p1", with an expiration time. Only the primary renews it. If it expires, the replicas compete for it, and etcd guarantees, by majority, that only one wins. The replica that is too far behind (`maximum_lag_on_failover`) does not compete.

```mermaid
flowchart LR
    A["Application"] --> X["Proxy"]
    X -->|writes| P[(p1)]
    X -.-> R1[(p2)]
    X -.-> R2[(p3)]
    P --- E{{"etcd: who is the primary?"}}
    R1 --- E
    R2 --- E
```

### Option 1: the driver itself chooses

It is the simplest, and needs no new server. The PostgreSQL client accepts several addresses, and tests which one accepts writes:

```text
host=p1,p2,p3 dbname=app user=app target_session_attrs=read-write connect_timeout=3
```

In Java:

```text
jdbc:postgresql://p1,p2,p3/app?targetServerType=primary&connectTimeout=3
```

I measured with the first form. A program inserting without stopping stayed **1.4 s** without writing in a planned exchange, and **23 s** when I killed the primary.

`connect_timeout` is mandatory. Without it, a machine that disappeared from the network can hold the attempt for minutes.

### Option 2: a proxy

Patroni answers through HTTP who is the primary. Only one server answers 200 in `/primary`, and HAProxy uses this:

```haproxy
listen primary
    bind *:5000
    option httpchk OPTIONS /primary
    http-check expect status 200
    default-server inter 3s fall 3 rise 2 on-marked-down shutdown-sessions
    server p1 10.0.0.11:5432 check port 8008
    server p2 10.0.0.12:5432 check port 8008
    server p3 10.0.0.13:5432 check port 8008
```

The application knows only one address. Use another port with `/replica` for the reads. `on-marked-down shutdown-sessions` cuts the connections with the old one, so that nobody continues talking to it.

The proxy cannot be only one: put it in two servers, or one beside each application.

### Which one to choose

| | Good | Attention |
|---|---|---|
| Several addresses in the driver | nothing new to maintain | each application needs the list |
| HAProxy | any language, separates the reads | one more service, in duplicate |
| Virtual IP | the address never changes | only on the same network |
| DNS | simple | many programs keep the old address |

### The open connections

No option saves the transaction in progress. The application receives an error, and needs to try again the **entire transaction**. For this, the operation must be able to repeat without duplicating: use a unique key for the request.

In the pool, limit the life of the connection (`maxLifetime` in HikariCP), so that it does not keep old ones forever.

### Test

Do a planned exchange with the application running, in the middle of the day, in staging. If someone needs to restart the application, it is not ready.

## Trade-offs

- **PgBouncer does not know who is the primary.** It joins connections; the choice is still from one of the options above.
- **Reading from a replica may bring old data.** Separate the ports only for whoever accepts this.
- **Start with option 1,** and move to the proxy when there are many applications.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 1, "Architectural Considerations", recipes "Considering quorum" and "Introducing indirection", p. 25-30 — doc
- [PostgreSQL Documentation — High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/warm-standby.html) — doc
- [Patroni Documentation — REST API (health-check endpoints for load balancers)](https://patroni.readthedocs.io/en/latest/rest_api.html) — doc
- [Patroni — example haproxy.cfg using the REST API health checks](https://github.com/patroni/patroni/blob/master/haproxy.cfg) — doc
