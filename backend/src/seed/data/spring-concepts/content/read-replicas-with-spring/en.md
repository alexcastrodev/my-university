---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Send the reads to a replica of the database and the writes to the primary, with Spring choosing by the `@Transactional(readOnly = true)` that you already write. And know what breaks: whoever writes and reads right after may not see their own change.

## Use Cases

- The primary is at the CPU limit and most of the load is reading.
- Heavy reports that get in the way of the application.
- Using the standby replica, which already exists for high availability.

## Deep Dive

### The configuration

Since Spring Framework 6.1.2, no custom routing class is needed:

```java
@Bean
@Primary
DataSource dataSource(@Qualifier("writer") DataSource writer, @Qualifier("reader") DataSource reader) {
    var proxy = new LazyConnectionDataSourceProxy(writer);
    proxy.setReadOnlyDataSource(reader);
    return proxy;
}
```

The `LazyConnectionDataSourceProxy` only takes a connection from the pool at the first SQL. By then it already knows whether the transaction is read-only, and chooses.

Without the delay it does not work. A transaction takes the connection when it **begins**, before a custom `AbstractRoutingDataSource` can see the `readOnly`. It is the classic mistake of those who write the routing by hand.

### Who goes where

Tested with two databases, each answering its own name:

| Call | Goes to |
|---|---|
| `@Transactional` | primary |
| `@Transactional(readOnly = true)` | **replica** |
| without a transaction | primary |
| `@Transactional` that calls a `readOnly` method | primary |

The two last rows are what we want. Without a transaction, there is no information, so the safe side wins. And inside a write transaction, the inner reading takes part in it and sees what was just written.

With JPA (`JpaTransactionManager`) the result was the same.

### Reading what you just wrote

```java
orders.create(order);              // primary
return orders.findSummary(id);     // readOnly: replica, which may not have received it yet
```

In the test, the primary had 1 and the replica answered 0. In production the delay is usually of milliseconds, and grows exactly when the load is high. The user creates an order, the list opens without it, and they create another.

Ways out, from the simplest to the most complete:

1. **Return what you already have**, instead of reading again.
2. **Read from the primary in critical flows**: use `@Transactional` without `readOnly`.
3. **Stay on the primary for some seconds** after a write of that user, with a mark in the session.
4. **Wait for the position**: PostgreSQL gives the position of the write (`pg_current_wal_lsn()`), and the replica says how far it has got (`pg_last_wal_replay_lsn()`).

Never decide something based on a replica: checking the balance on it and debiting from the primary sells what no longer exists.

### The replica needs to be a replica

In the test, I used a common database in place of the replica, and a write in a `readOnly` method **was accepted, without an error**, in the wrong place. The proxy assumes that the read-only DataSource is already configured as such. A real PostgreSQL replica refuses (`cannot execute UPDATE in a read-only transaction`). Even so, configure the pool:

```properties
app.reader.hikari.read-only=true
```

and use a database user with only `SELECT`.

### Following the delay

```sql
SELECT now() - pg_last_xact_replay_timestamp() AS delay;    -- on the replica
```

On a database without writes, this number grows even with everything in order. Compare with the position on the primary before waking somebody up.

### When the replica falls

The default is that the reads fail together. Decide before: the health check of the application should not depend on the replica, and a flag to send everything to the primary avoids a deploy in the middle of the incident. But confirm that the primary can take the full load.

## Trade-offs

- **Before a replica, look at the queries.** A missing index or an N+1 costs much less to fix than operating two databases.
- **It does not help writing.** All the changes are repeated on each replica.
- **Long queries on the replica are cancelled**, or delay the replication, depending on `max_standby_streaming_delay`. For heavy reports, use a dedicated replica.
- **Two pools, more connections.** Size both.
- **A cache may be enough** when the same data is read many times (see `spring-cache-abstraction-and-redis`).

## Documentation Links

- [Spring Framework: LazyConnectionDataSourceProxy](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/jdbc/datasource/LazyConnectionDataSourceProxy.html) - doc
- [PostgreSQL Documentation: Hot Standby](https://www.postgresql.org/docs/18/hot-standby.html) - doc
