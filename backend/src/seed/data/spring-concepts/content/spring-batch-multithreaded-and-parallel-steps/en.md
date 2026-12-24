---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When a job takes too long, there are several ways to do more than one thing at the same time. Each solves a different problem. This lesson helps you to choose, with measured times, and warns about one option that **loses data in a restart**.

## Use Cases

- Import products and customers at the same time.
- Accelerate a step that waits for an API.
- Decide between threads and partitions.

## Deep Dive

I tested everything with Spring Batch 6.1 and PostgreSQL 17.

### First discover what is slow

| What takes the time | Solution |
|---|---|
| writing row by row | write in groups (`spring-batch-database-item-writers`) |
| the processor waits for an API | threads in the step |
| reading and writing a very large table | partitions (`spring-batch-partitioning`) |
| two imports without a relation | steps in parallel |

The first line does not use any thread and usually gives the greatest gain. Start with it.

### Threads in a step: only the processor

```java
.reader(reader)
.processor(callPartner)
.writer(writer)
.taskExecutor(executor)
```

In the current step, `taskExecutor` runs **only the processor** in parallel. Reading and writing continue in one thread, in the original order. This makes it safe: an ordinary reader works, and the restart too.

With 200 items and calls of 50 ms, the time fell from 11.3 to 0.7 second, with 20 threads. If your processor is fast, the gain is zero.

One change that is easy to miss: with `taskExecutor`, `ChunkListener` **is not called**. I counted 2 calls without it and 0 with it.

In the books and in Spring Batch 5, entire chunks ran in parallel, and the reader had to be prepared for this. The advice about `SynchronizedItemStreamReader` comes from there.

### Steps in parallel: `split`

```java
@Bean
Job importAll(JobRepository jobRepository, Step products, Step customers, Step report) {
  Flow first = new FlowBuilder<SimpleFlow>("products").start(products).build();
  Flow second = new FlowBuilder<SimpleFlow>("customers").start(customers).build();
  Flow both = new FlowBuilder<SimpleFlow>("both")
      .split(new SimpleAsyncTaskExecutor("split-"))
      .add(first, second)
      .build();
  return new JobBuilder("importAll", jobRepository).start(both).next(report).end().build();
}
```

`report` starts when the two have finished. I tested three flows, of 1, 0.2 and 1 second, in which the short one fails:

| Execution | What ran | Time |
|---|---|---|
| first | the other two finished, and the job became `FAILED` | 1.0 s |
| restart | only the one that had failed, and the final step | 0.2 s |

### Local chunking: careful with the restart

`ChunkTaskExecutorItemWriter`, from version 6.1, gives entire chunks to a group of threads. It is fast, but the reader does not wait for the result. I tested 1,000 items with one chunk that fails:

| Execution | Status | Rows in the database |
|---|---|---|
| first | `FAILED` | 990 |
| restart | **`COMPLETED`** | **990** |

The 10 items were lost: when the error appeared, the reader had already saved a position further ahead. Use it only if you can run everything again from zero. For writing in parallel with a safe restart, use partitions.

## Trade-offs

- **The database is the limit.** Each thread that writes needs a connection. More threads than connections only create a queue.
- **In a `split`, one failure does not stop the others.** They go to the end, and only then does the job fail.
- **Two parallel steps cannot depend on each other.** If one reads what the other writes, put them in sequence.
- **Measure before and after.** With a fast processor, the exchange between threads can make the step slower.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 13, "Scaling and parallel processing", sections 13.1-13.4, "The scaling model" / "Multithreaded steps" / "Parallelizing processing (single machine)", p. 374-386 — doc
- [Spring Batch Reference — Scaling and Parallel Processing (Multi-threaded Step, Parallel Steps)](https://docs.spring.io/spring-batch/reference/scalability.html) — doc
- [Spring Batch 6.0 Migration Guide (XML namespace deprecation, new chunk-oriented model)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Batch API — SynchronizedItemStreamReader (org.springframework.batch.infrastructure.item.support)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/support/SynchronizedItemStreamReader.html) — doc
- [Spring Framework API — SimpleAsyncTaskExecutor (setVirtualThreads, concurrencyLimit)](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/core/task/SimpleAsyncTaskExecutor.html) — doc
