---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A step has only one writer, but the work may have several destinations: the database and a file, or a different file for each type of item. This lesson shows how to combine writers. It also shows why sending an e-mail inside a writer **sends the same message twice** when something fails.

## Use Cases

- Write to the database and to a file in the same step.
- Send each item to a different destination.
- Call a service that already exists for each item.

## Deep Dive

I tested everything with Spring Batch 6.1.

### Your own writer is a function

```java
ItemWriter<Product> writer = chunk -> chunk.forEach(productService::save);
```

This replaces `ItemWriterAdapter`, which receives the name of the method as text. If the service has a method that receives a list, prefer it: `chunk -> productService.saveAll(chunk.getItems())`.

### All the items to several destinations

```java
new CompositeItemWriter<>(List.of(databaseWriter, fileWriter));
```

Each writer receives the same chunk, in the order of the list. If one fails, the transaction of the database is undone, and the file writer discards what it had in memory.

### Each item to one destination

```java
@Bean
ClassifierCompositeItemWriter<Product> byStatus(
    FlatFileItemWriter<Product> activeFile, FlatFileItemWriter<Product> inactiveFile) {
  return new ClassifierCompositeItemWriterBuilder<Product>()
      .classifier(product -> product.active() ? activeFile : inactiveFile)
      .build();
}
```

`ClassifierCompositeItemWriter` does not open the files. I tested only with `.writer(byStatus)`, and the step failed:

```text
WriterNotOpenException: Writer must be open before it can be written to
```

Register each file in the step:

```java
new StepBuilder("export", jobRepository)
    .<Product, Product>chunk(100)
    .transactionManager(transactionManager)
    .reader(reader)
    .writer(byStatus)
    .stream(activeFile)
    .stream(inactiveFile)
    .build();
```

Writers for a database do not need this. `CompositeItemWriter` does not need it either: it opens its own.

If the function returns `null` for some item, the step fails with `NullPointerException`. Have a default destination.

### What cannot be undone

An e-mail and an HTTP call do not participate in the transaction. I tested 9 items in chunks of 3, with an error in the database in the second chunk, and then the restart:

| Order of the writers | Messages sent |
|---|---|
| e-mail, then database | **12: three customers received it twice** |
| database, then e-mail | 9 |

**Put what cannot be undone at the end.** This reduces the problem, but does not eliminate it: the commit can still fail after the sending, or the e-mail can fail in the middle of the chunk.

For a guarantee, write the message in a table, in the same transaction, and let another process send it. This is the lesson `outbox-pattern`, in System Design.

## Trade-offs

- **Two steps can be better than one composite.** If the second destination fails a lot, separate it. Then the restart does not repeat the first.
- **A slow destination holds the transaction.** While the writer waits for an HTTP call, the database keeps the locks of the chunk.
- **There are ready writers for Kafka, JMS, MongoDB and e-mail.** They solve the sending, but not the repetition.
- **Whoever receives the message must accept repetition.** Send a fixed identifier with each message, so that the other side can ignore the second one.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 6, "Writing data", sections 6.4-6.9, "Adapting existing services for reuse" … "Advanced writing techniques", p. 183-192 — doc
- [Spring Batch Reference — Creating Custom ItemReaders and ItemWriters](https://docs.spring.io/spring-batch/reference/readers-and-writers/custom.html) — doc
- [Spring Batch 6.0 API — ClassifierCompositeItemWriter (org.springframework.batch.infrastructure.item.support)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/support/ClassifierCompositeItemWriter.html) — doc
- [Spring Batch 6.0 API — CompositeItemWriter (org.springframework.batch.infrastructure.item.support)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/support/CompositeItemWriter.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
