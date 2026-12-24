---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

One bad line should not stop an import of one million. Spring Batch can skip it and continue. This lesson shows what happens in each phase, how to record what was skipped, and a mistake in this record that **makes the job fail on PostgreSQL**, exactly when it should help.

## Use Cases

- Import a file that has some invalid lines.
- Keep the skipped items in a table, for someone to correct them.
- Stop when there are too many errors.

## Deep Dive

I tested everything with Spring Batch 6.1 and PostgreSQL 17. The basic configuration, with `skip` and `skipLimit`, is in `spring-batch-fault-tolerant-step-configuration`.

### The cost depends on the phase

| Where it failed | What Spring Batch does |
|---|---|
| in the reader | goes to the next item |
| in the processor | goes to the next item |
| in the writer | undoes the chunk and writes the items **one by one**, each in its own transaction |

The writer receives the entire chunk, and an error does not say which item is bad. I tested 20 items in chunks of 10, with one duplicate. The writer was called 12 times, instead of 2, and 19 items were written.

With chunks of 1,000, each bad item in the writer costs 1,000 more transactions. Validate before, in the processor.

### Record what was skipped, in another transaction

```java
@Component
class SkippedItems implements SkipListener<Product, Product> {

  private final JdbcTemplate jdbc;
  private final TransactionTemplate newTransaction;

  SkippedItems(JdbcTemplate jdbc, PlatformTransactionManager transactionManager) {
    this.jdbc = jdbc;
    this.newTransaction = new TransactionTemplate(transactionManager);
    this.newTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
  }

  @Override
  public void onSkipInRead(Throwable t) { save("read", null, t); }

  @Override
  public void onSkipInProcess(Product item, Throwable t) { save("process", item.id(), t); }

  @Override
  public void onSkipInWrite(Product item, Throwable t) { save("write", item.id(), t); }

  private void save(String phase, String id, Throwable t) {
    newTransaction.executeWithoutResult(status -> jdbc.update(
        "insert into skipped_item (phase, product_id, reason) values (?, ?, ?)",
        phase, id, t.getMessage()));
  }
}
```

Register it with `.skipListener(skippedItems)`. The detail that matters is `REQUIRES_NEW`. I tested without it:

| Where it failed | Without `REQUIRES_NEW` | With it |
|---|---|---|
| writer | **the job fails**, and nothing is recorded | recorded |
| reader, and then the chunk fails | the record disappears | recorded |

In the first case, PostgreSQL does not accept any more commands in a transaction that had an error. The `insert` of the listener is refused, and this second error stops the step.

There is one side effect: after a restart, the same item can be recorded twice, because the chunk is read again. Use a key such as file and line, with `on conflict do nothing`.

### The limit is for each execution

I tested a file with 4 bad lines and `skipLimit(2)`. The first execution failed on the third bad line. The restart began at zero again, and accepted 2 more. If the total matters, count it in the table of skipped items.

### Your own rule

```java
SkipPolicy policy = (error, count) -> {
  if (!(error instanceof FlatFileParseException)) {
    return false;
  }
  if (count >= 100) {
    throw new SkipLimitExceededException(100, error);
  }
  return true;
};
```

Use it with `.skipPolicy(policy)`. It replaces `skip` and `skipLimit`.

**Never use `AlwaysSkipItemSkipPolicy` with a connection.** I tested a reader that always fails, as if the database had gone down. Spring Batch skipped the error and tried again, without end. I interrupted the test after 5,000 attempts. Skip only errors of the item, such as `FlatFileParseException`.

## Trade-offs

- **`COMPLETED` can hide a loss.** Send an alert when the number of skipped items goes above the normal.
- **A low limit is a protection.** If half of the file is wrong, probably the format changed, and the correct thing is to stop.
- **Keep the original line.** `FlatFileParseException` has `getInput()` and `getLineNumber()`. With them, someone can correct it and send it again.
- **To skip is not to filter.** An item that is correct but not necessary should return `null` in the processor (see `spring-batch-filtering-and-validating-items`).

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 8, "Implementing bulletproof jobs", sections 8.1-8.2, "What is a bulletproof job?" / "Skipping instead of failing", p. 223-234 — doc
- [Spring Batch API — SkipPolicy (org.springframework.batch.core.step.skip)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/skip/SkipPolicy.html) — doc
- [Spring Batch API — SkipListener (org.springframework.batch.core.listener)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/listener/SkipListener.html) — doc
- [Spring Batch Reference — Configuring Skip Logic](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/configuring-skip.html) — doc
- [Spring Batch 6.0 Migration Guide (package relocations)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
