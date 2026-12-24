---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In remote chunking, one process reads the items and sends them by a queue. Other servers process and write them. This lesson shows how it works in Spring Batch 6.1, why the restart is delicate, and why there is almost always a simpler option.

## Use Cases

- A very heavy calculation for each item, which does not fit in one server.
- Data that only one process can read, such as one file.
- Understand an existing system that uses this model.

## Deep Dive

I tested the code with Spring Batch 6.1, with queues in memory and PostgreSQL 17. In production, the queue is an external one, such as RabbitMQ or Kafka.

### How it works

```mermaid
flowchart LR
    R["manager: reads"] -->|chunks| Q1["queue of requests"]
    Q1 --> W1["worker 1"]
    Q1 --> W2["worker 2"]
    W1 -->|results| Q2["queue of replies"]
    W2 -->|results| Q2
    Q2 --> R
```

The **items** travel in the queue. For this reason, it is only worth it when processing costs much more than sending.

### Before: is there something simpler?

| Situation | Simpler option |
|---|---|
| the processor waits for an API | threads in the same process: 11.3 s became 0.7 s in my test |
| the data is in a table | partitions: nothing travels except the limits (`spring-batch-partitioning`) |
| items arrive all day | an ordinary consumer of the queue, without Spring Batch |

Remote chunking is left for the case in which the CPU of one server is not enough **and** the data cannot be divided.

### The manager

```java
@Bean
Step manager(JobRepository jobRepository, PlatformTransactionManager transactionManager,
    ItemReader<Product> reader, MessageChannel requests, SubscribableChannel replies) {
  return new RemoteChunkingManagerBuilder("manager", jobRepository)
      .outputChannel(requests)
      .inputChannel(replies)
      .<Product, Product>chunk(100)
      .reader(reader)
      .transactionManager(transactionManager)
      .build();
}
```

`RemoteChunkingManagerBuilder` is from version 6.1. `RemoteChunkingManagerStepBuilder`, which appears in most examples, is deprecated and will be removed in version 7.

### The worker

```java
@Bean
IntegrationFlow worker(ItemProcessor<Product, Product> processor, ItemWriter<Product> writer,
    MessageChannel requests, MessageChannel replies) {
  return new RemoteChunkingWorkerBuilder<Product, Product>()
      .itemProcessor(processor)
      .itemWriter(writer)
      .inputChannel(requests)
      .outputChannel(replies)
      .build();
}
```

The transaction of the worker is yours: put `@Transactional` in the method that writes. The dependency is `spring-batch-integration`.

### When a chunk fails

I tested 1,000 items in chunks of 10, with one chunk that fails in the worker:

| Moment | Result |
|---|---|
| first execution | `FAILED`, with 160 rows written |
| restart | **waited for old replies, and did not advance in 50 seconds** |

The manager saves how many replies are missing. In the restart, it first waits for them. If a reply was lost, it waits until the time runs out and fails with `Timed out waiting for back log on open`.

- **The two queues must keep the messages on disk.** A queue in memory loses them when the server restarts.
- **The writing must accept repetition.** The queue can deliver the same chunk twice (see `spring-batch-transaction-patterns`).
- **`maxWaitTimeouts` must cover the slowest chunk.** With a value of 3, a job without any error became `FAILED` in my test, because the manager gave up before the last chunks.

## Trade-offs

- **It is a distributed system.** You must deploy, monitor and update the manager, the workers and the queue. The versions of the classes must match.
- **The reader is the limit.** There is only one. If reading is the slow part, more workers do not help.
- **The order is not guaranteed.** The chunks finish in any sequence.
- **Compare the totals at the end.** Count what was read and what is in the database.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 13, "Scaling and parallel processing", section 13.4 "Remote chunking (multiple machines)", p. 387-394 — [Manning](https://www.manning.com/books/spring-batch-in-action) — doc
- [Spring Batch Reference — Scaling and Parallel Processing (Remote Chunking, Local Chunking, Remote Step, Partitioning)](https://docs.spring.io/spring-batch/reference/scalability.html) — doc
- [Spring Batch Reference — Spring Batch Integration: Externalizing Batch Process Execution (Remote Chunking manager/worker configuration, @EnableBatchIntegration)](https://docs.spring.io/spring-batch/reference/spring-batch-integration/externalizing-execution.html) — doc
- [Spring Batch 6.0 Migration Guide (ChunkHandler → ChunkRequestHandler, ChunkProvider/ChunkOrientedTasklet deprecation, new chunk model)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Batch API — org.springframework.batch.integration.chunk package summary (ChunkRequestHandler, ChunkProcessorChunkRequestHandler, ChunkTaskExecutorItemWriter)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/integration/chunk/package-summary.html) — doc
- [Spring Batch API — RemoteChunkingManagerStepBuilder (inputChannel, outputChannel, throttleLimit, maxWaitTimeouts)](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/integration/chunk/RemoteChunkingManagerStepBuilder.html) — doc
- [Spring Batch API — RemoteChunkingWorkerBuilder (build() returns an IntegrationFlow)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/integration/chunk/RemoteChunkingWorkerBuilder.html) — doc
- [Spring Batch API — ChunkProcessor (process(Chunk, StepContribution) new in 6.0; old argument order deprecated)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/item/ChunkProcessor.html) — doc
