---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Each chunk is a transaction: either all its items are written, or none. This lesson shows what is inside this transaction, the setting that many people forget and that leaves the database without any protection, and how `REQUIRES_NEW` in a service writes data of a chunk that failed.

## Use Cases

- Understand which data remains after an error.
- Prevent a stuck chunk from holding the database for hours.
- Call services with `@Transactional` inside a job.

## Deep Dive

I tested everything with Spring Batch 6.1, Spring Boot 4.2 and PostgreSQL 17.

### What is inside the transaction

```mermaid
flowchart LR
    subgraph T["one transaction"]
        R["read 100"] --> P["process 100"] --> W["write 100"] --> M["save the position"]
    end
    T --> C["commit"]
    C --> T
```

I checked each phase: reading, processing, writing and the methods of `ChunkListener` run inside the same transaction. The position of the step is saved in it too. For this reason, the data and the position never disagree.

### `transactionManager` is optional, and you need it

```java
.<Product, Product>chunk(100)
.transactionManager(transactionManager)
```

Without the second line, the code compiles and runs, but **an error does not undo the chunk.** In my test, 156 rows remained in the database, instead of 100. The same applies to `.tasklet(...)`: use `.tasklet(work, transactionManager)`.

With Spring Boot, receive the `PlatformTransactionManager` as a parameter. It is already the correct one for JDBC or JPA.

### A time limit

```java
var attribute = new DefaultTransactionAttribute();
attribute.setTimeout(30);

new StepBuilder("import", jobRepository)
    .<Product, Product>chunk(100)
    .transactionManager(transactionManager)
    .transactionAttribute(attribute)
    .reader(reader)
    .writer(writer)
    .build();
```

The limit counts in seconds and applies to each chunk. **It does not interrupt the code.** I tested a limit of 1 second with a writer that takes 1.5: the writer went to the end, and the commit was refused with `TransactionTimedOutException`. For a stuck call, configure the limit of the HTTP client or of the database.

With the same object you can change the isolation, with `setIsolationLevel`. Most jobs do not need it.

### `@Transactional` in the services that the writer calls

I wrote 5 items through a service, and then the chunk failed:

| In the service | Rows that remained |
|---|---|
| `@Transactional` | 0 |
| `@Transactional(propagation = REQUIRES_NEW)` | **5** |

The common annotation joins the transaction of the chunk, and is undone with it. `REQUIRES_NEW` opens another one, which is confirmed immediately. After the restart, these 5 are written again.

Use `REQUIRES_NEW` only for what must survive the error, such as a record of the failure.

### Outside the transaction

If a step does not use a database, such as one that unzips a file, `.tasklet(work)` without a transaction manager is correct. It avoids holding a connection for nothing.

## Trade-offs

- **The size of the chunk is the size of the loss.** With 10,000 items, an error on the last one undoes 9,999. It also holds the locks for longer.
- **An HTTP call inside the chunk holds the connection.** With many jobs, the pool ends. Call before, in another step, or in small chunks.
- **`REQUIRES_NEW` uses a second connection.** With a pool of size 1, the job waits for itself, until the time limit.
- **Two databases are two transactions.** One can confirm and the other fail. See `spring-batch-transaction-patterns`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 9, "Transaction management", sections 9.1-9.3, "A transaction primer" … "Transaction configuration", p. 252-259 — doc
- [Spring Batch Reference — Transaction Attributes (`.transactionManager()` / `.transactionAttribute()`)](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/transaction-attributes.html) — doc
- [Spring Batch 6.0 API — ResourcelessTransactionManager (org.springframework.batch.infrastructure.support.transaction)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/support/transaction/ResourcelessTransactionManager.html) — doc
- [Spring Batch 6.0 Migration Guide (jakarta.transaction, package relocations, XML namespace deprecation)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Framework Reference — Transaction Strategies (PlatformTransactionManager)](https://docs.spring.io/spring-framework/reference/data-access/transaction/strategies.html) — doc
