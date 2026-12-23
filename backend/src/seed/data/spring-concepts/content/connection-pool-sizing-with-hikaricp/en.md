---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

The application is slow, and the log shows `Connection is not available, request timed out`. The reaction is almost always the same: increase the pool from 10 to 100. Usually it does not improve anything, and sometimes it makes it worse.

A connection is not a place in a queue. On the PostgreSQL side it is a process that competes for the same CPUs. This concept measures pools of 2 to 90 connections, shows how to calculate the size, and the two mistakes that exhaust any pool.

## Use Cases

- **Defining the pool** of a new service, instead of accepting the default without knowing why.
- **Investigating timeouts** when getting a connection.
- **Adding instances**, when the total starts to approach the limit of the database.
- **Turning on virtual threads**, which take away the limit that existed before.

## Deep Dive

### A pool of 90 against one of 2

200 threads asking all the time for a query that adds up 3,000 rows, on a PostgreSQL 18 with **2 CPUs**:

| Pool | Queries per second | p99 |
|---|---|---|
| **2** | 5,197 | 1.3 s |
| 5 | 5,617 | 1.5 s |
| 10 | 4,978 | 1.0 s |
| 20 | 5,138 | 0.7 s |
| 50 | 4,648 | 0.8 s |
| **90** | 4,819 | 0.7 s |

Forty-five times more connections, and the database delivered the same. With 2 CPUs, it executes 2 queries at a time. The other 88 do not go faster: they wait **inside the database**, instead of waiting in your application.

And they cost there: each connection is a process with its own memory, and when many are active, they compete for locks.

### Where to start

The HikariCP documentation takes a formula from the PostgreSQL project:

```text
connections = (CPU cores of the database * 2) + disks
```

For 4 cores and an SSD, about 10, which is the default of HikariCP. It is a starting point, and not a law: measure with your load.

The other way is by the need, with Little's law: `requests per second × time with the connection`. 200 per second, for 15 ms each, occupy **3** connections on average. If your account gives 40, the problem is probably in the time, and not in the pool.

### It is the total that counts

The limit is of the database, and the pool is of each instance. 10 instances with a pool of 20 are 200 connections, and the default limit of PostgreSQL is 100. During a deploy, the old and new instances coexist, and the number doubles for some minutes.

With many instances, put PgBouncer in the middle. See `postgresql-connection-pooling-haproxy-pgbouncer`.

### Mistake 1: holding the connection without using it

```java
@Transactional
public void pay(long orderId) {
    Order order = orders.findById(orderId).orElseThrow();
    var receipt = paymentApi.charge(order);      // 800 ms, with the connection held
    order.paid(receipt.id());
}
```

The transaction starts when the method starts, and the connection stays held for the 800 ms of the payment service. With 50 payments per second, that is 40 connections doing nothing. When the external service gets slow, your **whole** application stops, including the screens that have nothing to do with payment.

Separate it: one short transaction to read, the call outside, another short one to record. For this to be safe in case of a crash in the middle, see `idempotent-endpoints-in-spring`.

`open-in-view` does the same silently: it is on by default in Spring Boot, and can keep the connection until the end of the response. Turn it off.

### Mistake 2: needing two

With `REQUIRES_NEW`, or by asking for a connection inside another, a task needs **two at the same time**. I ran 10 of these together, with a pool of 10:

```text
Connection is not available, request timed out after 2000ms (total=10, active=10, idle=0, waiting=0)
```

All 10 failed. Each one had the first and waited for the second, which would never come. It is a deadlock, and the database does not see it, because for it nobody is waiting. In tests with one user it never happens.

The formula to avoid it: `threads × (connections per task - 1) + 1`. Here, 11. But the best solution is not to need two.

### The configuration

```properties
spring.datasource.hikari.maximum-pool-size=10
spring.datasource.hikari.connection-timeout=3000
spring.datasource.hikari.leak-detection-threshold=20000
spring.jpa.open-in-view=false
```

- **`connection-timeout`**: the default is 30 seconds. Nobody waits for that long on a screen. With 3, the error comes early, and the threads are not all stuck.
- **`leak-detection-threshold`**: writes in the log where the code is that has held a connection for more than 20 seconds. It finds mistake 1.

With Actuator, follow `hikaricp.connections.pending` (who is waiting) and `hikaricp.connections.usage` (for how long each one is held). If `pending` goes up and the CPU of the database is low, somebody is holding connections. If the CPU is high, the problem is in the queries.

### With virtual threads

Before, 200 threads from Tomcat limited how many people reached the pool. With virtual threads, this limit does not exist: 5,000 requests can wait for 10 connections, and most of them will give up. The pool continues to be the right limit. Make the wait short, and refuse early what does not fit.

## Trade-offs

- **A small pool with a queue is better than a big one.** The queue in the application is cheap, and visible in a metric.
- **Slow and fast queries in the same pool hurt each other.** One report holds a connection for a minute. Give the reports their own pool, of 2, or a replica.
- **My test had everything in memory.** If your database reads a lot from the disk, connections wait for the disk, and a few more help.
- **An idle connection also costs**, but little. Fixed size (`minimum-idle` equal to the maximum, the default) avoids creating connections at the peak, which is the worst time.
- **Before touching the pool, look at the slowest query.** Going from 150 ms to 15 with an index is worth the same as a pool 10 times larger.

## Documentation Links

- [HikariCP: About Pool Sizing](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing) - doc
- [PostgreSQL wiki: Number Of Database Connections](https://wiki.postgresql.org/wiki/Number_Of_Database_Connections) - doc
- [Spring Boot: SQL databases and connection pools](https://docs.spring.io/spring-boot/reference/data/sql.html) - doc
