---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A listener is code that Spring Batch calls at certain moments: when the job ends, when an item is skipped, when a chunk is written. With it, you send alerts and record problems without changing the reader or the writer. This lesson also shows two cases in which the listener does not do what it seems to do.

## Use Cases

- Send an alert when a job fails.
- Record each skipped item, so that somebody can correct it.
- Make a step fail when the file was empty.

## Deep Dive

I tested everything with Spring Batch 6.1.

### Which one to use

| Listener | When it is called |
|---|---|
| `JobExecutionListener` | before and after the job |
| `StepExecutionListener` | before and after the step |
| `ChunkListener` | before and after each chunk |
| `ItemReadListener`, `ItemProcessListener`, `ItemWriteListener` | at each item or write |
| `SkipListener` | when an item is skipped |

All the methods have an empty implementation. Write only those that you need.

### Alert when a job fails

```java
class NotifyOnFailure implements JobExecutionListener {

  @Override
  public void afterJob(JobExecution execution) {
    if (execution.getStatus() == BatchStatus.FAILED) {
      alerts.send(execution.getJobInstance().getJobName(), execution.getAllFailureExceptions());
    }
  }
}
```

Register it with `.listener(...)` in the `JobBuilder`. `afterJob` runs after success and after failure, so check the status.

### Record the skipped items

```java
class SkipLogger implements SkipListener<Product, Product> {

  @Override
  public void onSkipInRead(Throwable t) {
    log.warn("line skipped: {}", t.getMessage());
  }

  @Override
  public void onSkipInProcess(Product item, Throwable t) {
    log.warn("{} skipped in the processor", item.id(), t);
  }

  @Override
  public void onSkipInWrite(Product item, Throwable t) {
    log.warn("{} skipped in the writer", item.id(), t);
  }
}
```

Register it with `.skipListener(...)` or `.listener(...)` in the step.

### With annotations, without an interface

```java
class ProductAudit {

  @AfterWrite
  void written(Chunk<? extends Product> chunk) { ... }

  @OnSkipInProcess
  void skipped(Product item, Throwable t) { ... }
}
```

Give the object to `.listener(new ProductAudit())`. It works in the same way.

### Old `ChunkListener`: compiles, but is never called

The interface has two versions of the same methods. The old ones receive a `ChunkContext`. The current ones receive the `Chunk`:

| Method written | In the old step, `chunk(n, tm)` | In the current step, `chunk(n)` |
|---|---|---|
| `beforeChunk(ChunkContext)` | called | **never called** |
| `beforeChunk(Chunk)` | not used | called |

When you move a step to the current API, change the listener too. The compiler does not give an error.

### Returning `FAILED` does not stop the job

`afterStep` can change the final result of the step. But I returned only `ExitStatus.FAILED`, and **the next step ran, and the job finished as `COMPLETED`.** To stop it, change the status too:

```java
@Override
public ExitStatus afterStep(StepExecution execution) {
  if (execution.getReadCount() == 0) {
    execution.setStatus(BatchStatus.FAILED);     // this stops the job
    return ExitStatus.FAILED;
  }
  return null;                                   // does not change the result
}
```

With `setStatus`, the job ended as `FAILED`, and the next step did not run.

## Trade-offs

- **An exception in the listener has a different effect in each place.** In `beforeJob`, the job failed. In `afterJob` and `afterStep`, the error only went to the log, and the job finished as `COMPLETED`. Do not put a mandatory check in them by throwing an exception.
- **An alert in `afterJob` does not cover a process that was killed.** Nobody calls the listener in this case. Also monitor, from outside, whether the job finished on time.
- **A listener for each item runs millions of times.** Prefer one for each chunk or step.
- **`onReadError` is not `onSkipInRead`.** The first is called at each error. The second, only when the item was really ignored.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", section 3.4.3, "Using listeners to provide additional processing", p. 78-83 — doc
- [Spring Batch Reference — Intercepting Step Execution (listener interfaces and annotations)](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/intercepting-execution.html) — doc
- [Spring Batch API — Deprecated List (RepeatListenerSupport removal)](https://docs.spring.io/spring-batch/docs/current/api/deprecated-list.html) — doc
- [Spring Framework API — RetryListener (org.springframework.core.retry)](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/core/retry/RetryListener.html) — doc
