---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`jobOperator.start(...)` waits for the job to finish. This is right for a program that runs only the job, and wrong for a web request. This lesson shows how to start a job in another thread, and what changes for the code that called it.

## Use Cases

- Start a job from a button on a page, without holding the request.
- Limit how many jobs run at the same time.
- Follow a job that is already running.

## Deep Dive

I tested everything with Spring Batch 6.1 and Spring Boot 4.2.

### The default: wait until the end

```java
JobExecution execution = jobOperator.start(importProducts, parameters);
// the job has already finished here
```

I called this from an HTTP request, with a job of 6 seconds. **The request took 6.4 seconds.** With many requests like this, the server has no threads left for the others.

### In another thread

Declare a `TaskExecutor` with `@BatchTaskExecutor`. Spring Boot gives it to the `JobOperator`:

```java
@Bean
@BatchTaskExecutor
TaskExecutor batchExecutor() {
  var executor = new SimpleAsyncTaskExecutor("batch-");
  executor.setConcurrencyLimit(4);
  return executor;
}
```

The same request then took 0.06 second. The job continues in a `batch-` thread.

```mermaid
sequenceDiagram
    participant C as Your code
    participant O as JobOperator
    participant T as batch- thread
    C->>O: start(job, parameters)
    O->>T: runs the job
    O-->>C: JobExecution (STARTING)
    T-->>T: works
    C->>O: later, asks for the status
```

### The returned value changes meaning

| | Without executor | With executor |
|---|---|---|
| `start` returns | after the end | immediately |
| status in the return | `COMPLETED` or `FAILED` | `STARTING` |
| error inside the job | in the status | in the status, **later** |

With the executor, a return without an exception does not mean success. Keep the `id` and ask for the status:

```java
JobExecution current = jobRepository.getJobExecution(id);
```

### The limit of jobs

With `setConcurrencyLimit(4)`, the fifth `start` **waits** for a free place. I tested it with a limit of 2: the call that exceeded it was held for 1 second, until a job finished. This protects the server, but the request waits again. If you prefer an error, use `setRejectTasksWhenLimitReached(true)`.

## Trade-offs

- **Do not use the executor in a program that runs only one job.** In it, waiting is what you want. The exit code depends on the final result.
- **A job in the web server uses its memory and its CPU.** A heavy job deserves its own process.
- **When the server stops, the job stops too.** See `spring-batch-stopping-jobs-gracefully` before you put this in production.
- **In old code,** you will find `SimpleJobLauncher` and `jobLauncher.run(...)`. The first no longer exists, and the second has been deprecated since version 6.0.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.1, "Launching concepts", p. 88-92 — doc
- [Spring Batch API — JobOperator (6.0)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/JobOperator.html) — doc
- [Spring Batch API — TaskExecutorJobOperator](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/support/TaskExecutorJobOperator.html) — doc
- [Spring Batch 6.0 Migration Guide — JobLauncher deprecated in favor of JobOperator](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
