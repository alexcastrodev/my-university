---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The Java driver of Cassandra is fast in parallel: 5,000 writes fell from 1,350 to 81 ms. But without a limit, of 200,000 writes sent at once, **63,475 failed**. This lesson shows the code of the every day, and three defaults that surprise.

## Use Cases

- Connect a Java application to Cassandra.
- Load a lot of data quickly, without losing any.
- Avoid the errors of null and of pages.

## Deep Dive

I ran everything with Cassandra 5.0 and the driver 4.19 (`org.apache.cassandra:java-driver-core`).

### One session, for the entire application

```java
CqlSession session = CqlSession.builder()
    .addContactPoint(new InetSocketAddress("cassandra", 9042))
    .withLocalDatacenter("dc1")
    .withKeyspace("app")
    .build();
```

Opening it took 2 seconds: create one when the application starts, and close it at the end. The *local data center* is required: without it, `IllegalStateException`.

### Prepare the commands

```java
PreparedStatement insert = session.prepare("INSERT INTO orders (id, customer) VALUES (?, ?)");

session.execute(insert.bind(1, "ana"));
```

Prepare **once**, and keep the object. The server does not need to understand the text again, and the driver knows which node has the data, and goes straight to it. It also protects from injection.

### In parallel, with a limit

| 5,000 writes | Time |
|---|---|
| One at a time, with text | 1,551 ms |
| One at a time, prepared | 1,350 ms |
| In `BATCH`es of 50, different partitions | 214 ms |
| `executeAsync`, 128 at a time | **81 ms** |

The parallel beats the batch, and does not weigh on a single node. But the limit is mandatory:

```java
Semaphore limit = new Semaphore(128);
AtomicInteger failures = new AtomicInteger();

for (int id = 0; id < 200_000; id++) {
    limit.acquire();
    session.executeAsync(insert.bind(id, "ana")).whenComplete((result, error) -> {
        if (error != null) failures.incrementAndGet();
        limit.release();
    });
}
limit.acquire(128);
```

Without the `Semaphore`, I sent 200,000 at once: 63,475 failed with `AllNodesFailedException`. And if nobody looks at the result of `executeAsync`, the failures are **silent**.

### Three defaults that surprise

| Default | Consequence |
|---|---|
| Consistency `LOCAL_ONE` | may not read what you just wrote. Use `LOCAL_QUORUM` |
| Timeout of 2 seconds | long searches fail |
| Pages of 5,000 rows | the loop searches the next ones by itself; counting what arrived does not give the total |

About the last one: in a search of 12,000 rows, `getAvailableWithoutFetching()` said 5,000. Going through with `for` brought the 12,000.

```properties
# application.conf
datastax-java-driver {
  basic.request.consistency = LOCAL_QUORUM
  basic.request.timeout = 5 seconds
}
```

### Null

| I did | Result |
|---|---|
| `getInt` in an empty column | **0**, and not an error. Ask with `isNull` |
| `bind(1, null)` | **deleted** the value, and created a mark |
| `bind()` without filling in the column | kept the old value |

### To repeat, or not

The driver only repeats by itself what it knows to be safe. Mark the commands that can be done twice, such as an `INSERT` with all of the values:

```java
SimpleStatement.newInstance("INSERT INTO orders (id, customer) VALUES (?, ?)", 1, "ana")
    .setIdempotent(true);
```

Never mark a counter (`v = v + 1`).

## Trade-offs

- **Spring Data Cassandra** makes the beginning simple, and hides which query is done. Turn on the log of the commands.
- **The old name,** `com.datastax.oss`, stopped receiving new versions: use `org.apache.cassandra`.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022) — Chapter 8, "Application Development with Drivers"](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) — doc
- [Java Driver for Apache Cassandra — official documentation (Apache Software Foundation)](https://apache.github.io/cassandra-java-driver/) — doc
- [Java Driver for Apache Cassandra — GitHub repository (org.apache.cassandra, 4.19.x)](https://github.com/apache/cassandra-java-driver) — doc
- [Java Driver for Apache Cassandra — CqlSession API reference](https://apache.github.io/cassandra-java-driver/4.19.0/api/com/datastax/oss/driver/api/core/CqlSession.html) — doc
- [Java Driver for Apache Cassandra — Object Mapper manual](https://apache.github.io/cassandra-java-driver/4.19.0/mapper/) — doc
- [Java Driver for Apache Cassandra — Asynchronous programming manual](https://apache.github.io/cassandra-java-driver/4.19.0/core/async/) — doc
- [Java Driver for Apache Cassandra — Configuration reference](https://apache.github.io/cassandra-java-driver/4.19.0/core/configuration/) — doc
