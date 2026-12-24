---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A server spends most of its time **waiting**: for the database, for another API, for the customer. This lesson compares three ways of serving 1,000 connections at the same time and shows why virtual threads made most asynchronous code unnecessary.

## Use Cases

- Choose between a pool of threads, NIO and virtual threads.
- Understand why a server stops answering with the CPU at 5%.
- Avoid blocking the only thread of an event loop.

## Deep Dive

I ran everything with JDK 25. Each request waits 100 ms, as if it were consulting a database.

### The three ways

| Way | 1,000 simultaneous connections |
|---|---|
| pool of 50 threads | 2,234 ms |
| selector (NIO), one thread | 216 ms |
| **virtual threads** | **171 ms** |

### Pool: the threads run out

Each connection occupies one thread while it waits. With 50 threads and 1,000 requests of 100 ms, there are 20 rounds: 2 seconds. The CPU does almost nothing. The queue is what grows.

### Selector: one thread takes care of all

With NIO, one thread asks the system "which connections have something to read?" and takes care only of those. It is the base of Netty, of the event loop and of WebFlux.

The price is the code: nothing can wait. You write what to do **after**, with callbacks or reactive types.

And there is a trap. I put a wait of 100 ms **inside** the event loop:

| | Time |
|---|---|
| 1,000 connections, without blocking | 216 ms |
| **50** connections, with the wait inside | **5,329 ms** |

While the only thread waits, nobody is served. A JDBC query or a `Thread.sleep` in the wrong place does this to the whole server.

### Virtual threads: simple code, same result

```java
try (var server = new ServerSocket(8080);
     var executor = Executors.newVirtualThreadPerTaskExecutor()) {
  while (true) {
    var socket = server.accept();
    executor.submit(() -> answer(socket));
  }
}
```

`answer` reads, consults and writes, one line after the other, with normal exceptions. When it waits, the virtual thread leaves the real thread free for another one. In Java, below, it is the same mechanism of NIO.

In Spring Boot, one line turns it on:

```properties
spring.threads.virtual.enabled=true
```

### The limit goes to another place

With 1,000 requests at the same time, the database receives 1,000 requests for a connection. If its pool has 10, the queue is now there. Limit what is scarce with a `Semaphore` or with the size of the connection pool (see `thread-pool-sizing`).

### What to choose

| Situation | Choice |
|---|---|
| common API, with a database and calls to others | **virtual threads** |
| calculation that uses CPU | pool with the number of cores |
| proxy, or many open connections with data passing all the time | Netty or another one based on NIO |

## Trade-offs

- **Virtual threads do not make anything faster.** They only allow many waits at the same time.
- **You do not need to rewrite what already works with WebFlux.** But, in a new project, think if it is worth the complexity.
- **Before JDK 24, `synchronized` with a wait inside held the real thread.** With JDK 21, look for this in your code and in the libraries.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 10 "Java Servers", pp. 307-315 — book
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444) — doc
- [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491) — doc
- [Selector — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/channels/Selector.html) — doc
