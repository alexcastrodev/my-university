---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

By default, one bad item makes the whole step fail. This lesson shows how to skip a limited number of bad items and how to try again after a temporary error, such as a deadlock. It also shows a case in which the retry of Spring Batch 6 never works.

## Use Cases

- Import a file with a few bad lines, without losing the thousands of good ones.
- Try again when another process causes a deadlock.
- Stop the step when there are too many errors, because the file is probably wrong.

## Deep Dive

I tested everything with Spring Batch 6.1, Spring Boot 4.2 and PostgreSQL 17.

### Skip and retry

```java
@Bean
Step readWrite(JobRepository jobRepository, PlatformTransactionManager transactionManager,
    ItemReader<Product> reader, ProductWriter writer) {
  return new StepBuilder("readWrite", jobRepository)
      .<Product, Product>chunk(100)
      .transactionManager(transactionManager)
      .reader(reader)
      .writer(writer)
      .faultTolerant()
      .skip(FlatFileParseException.class)
      .skipLimit(20)
      .retryPolicy(RetryPolicy.builder()
          .maxRetries(3)
          .delay(Duration.ofMillis(200))
          .includes(PessimisticLockingFailureException.class)
          .build())
      .build();
}
```

- **`skip`** ignores the item. Above `skipLimit`, the step fails. With a limit of 5 and 6 bad items, the result was `FAILED`.
- **`retryPolicy`** tries again. `RetryPolicy` is in `org.springframework.core.retry`, from Spring Framework.

I tested this step with 250 lines, 3 of them bad, and one real deadlock. It finished with 247 rows in the database.

```mermaid
flowchart TD
    I["An item fails"] --> R{"Can it be retried?"}
    R -->|yes, there are retries left| I
    R -->|no| S{"Can it be skipped?"}
    S -->|yes, below the limit| Sk["skips the item"]
    S -->|no| F["the step fails"]
```

### Always pass the `transactionManager`

In the current API, `.transactionManager(...)` is optional. Without it, **the database is not rolled back.** I tested 300 items in chunks of 100, with an error on item 157:

| Step | Rows in the database |
|---|---|
| with `.transactionManager(...)` | 100 (the first chunk) |
| without it | 156 |

In the second case, a restart reads item 101 again and finds rows that already exist. There is no warning. The same happens with `.tasklet(...)`.

### The retry happens in the same transaction

This is the biggest change in version 6. The old step rolled back and tried again in a new transaction. The current one tries again **inside the same transaction.**

In PostgreSQL, after an error in a statement, the transaction does not accept any other statement. For this reason, the retry fails until the attempts end. With a real deadlock:

| Step | Result |
|---|---|
| old, `chunk(5, transactionManager)` | `COMPLETED` |
| current, `chunk(5)` | `FAILED` after 4 attempts |
| current, writer with `NESTED` | `COMPLETED` |

`NESTED` creates a savepoint: a point inside the transaction to which the database can go back. The retry starts from there:

```java
@Component
class ProductWriter implements ItemWriter<Product> {

  private final JdbcTemplate jdbc;

  ProductWriter(JdbcTemplate jdbc) { this.jdbc = jdbc; }

  @Override
  @Transactional(propagation = Propagation.NESTED)
  public void write(Chunk<? extends Product> chunk) {
    jdbc.batchUpdate("insert into product (id, name, price) values (?, ?, ?)",
        chunk.getItems(), 100, (ps, p) -> {
          ps.setString(1, p.id());
          ps.setString(2, p.name());
          ps.setBigDecimal(3, p.price());
        });
  }
}
```

This works with `JdbcTransactionManager`, which I used in the test. MySQL (InnoDB) rolls back the **entire** transaction on a deadlock, so the savepoint is lost. In that case, let the step fail and restart the job.

A retry of a call to an external service, which does not use the transaction, works without `NESTED`.

### From the old API to the current one

`chunk(100, transactionManager)` has been deprecated since version 6.0, and will be removed.

| Old step | Current step |
|---|---|
| `.chunk(100, tm)` | `.chunk(100).transactionManager(tm)` |
| `.skip(X)`, `.skipLimit(n)` | the same |
| `.retry(X)`, `.retryLimit(3)`: 3 calls in total | the same names, but **4** calls: the first and 3 retries |
| no wait between attempts | waits **1 second** by default |
| `.noSkip(X)` | `.skipPolicy(...)` |
| `.noRollback(X)`, `.retryContextCache(...)` | do not exist |

To change the wait, use `retryPolicy`, as in the example.

## Trade-offs

- **Skipping loses data.** Record each skipped item with a `SkipListener`. Without this, nobody knows what is missing.
- **An error in the writer costs more than one in the reader.** The writer receives the whole chunk, and Spring Batch does not know which item failed. It writes the items one by one to find out. In my test, one bad item in a chunk of 100 caused 100 more calls to the writer, and the processor ran again for the 100 items.
- **The processor can run more than once for the same item.** Do not send an email or charge a card inside it.
- **Do not retry a permanent error.** A line in the wrong format will still be wrong on the fourth attempt.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", sections 3.2.4-3.2.5, p. 61-71 — doc
- [Spring Batch API — FaultTolerantStepBuilder (deprecated since 6.0)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/builder/FaultTolerantStepBuilder.html) — doc
- [Spring Batch API: ChunkOrientedStepBuilder](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/builder/ChunkOrientedStepBuilder.html)
- [Spring Batch API — LimitCheckingItemSkipPolicy](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/core/step/skip/LimitCheckingItemSkipPolicy.html) — doc
- [Spring Batch 6.0 release announcement](https://spring.io/blog/2025/08/20/spring-batch-6/) — doc
