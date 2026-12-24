---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When a job fails in the middle, you do not need to start again from zero. Spring Batch knows which steps have finished and which item it stopped at. This lesson shows how the restart works, and the simplest way to break it: changing the input file before restarting.

## Use Cases

- Continue an import of hours after correcting the error.
- Download the file again in the restart, even if this step had already finished.
- Recover a job whose server was turned off.

## Deep Dive

I tested everything with Spring Batch 6.1 and PostgreSQL 17.

### How to restart

```java
JobExecution failed = jobRepository.getJobExecution(id);
JobExecution next = jobOperator.restart(failed);
```

Starting the job again with **the same parameters** has the same effect. With other parameters, it is a new execution, from the beginning.

### What runs again

A job with two steps failed in the second, on item 12 of 20, with chunks of 5:

| Step | First execution | Restart |
|---|---|---|
| `prepare` | finished | **does not run** |
| `import` | 10 items written | continues from item 11 |

The position is saved in each commit, together with the data. For this reason, no item is lost or repeated.

### A step that must always run

If the first step downloads the file, the restart may need it again, for example on another server:

```java
@Bean
Step downloadFile(JobRepository jobRepository, Tasklet download) {
  return new StepBuilder("downloadFile", jobRepository)
      .tasklet(download)
      .allowStartIfComplete(true)
      .build();
}
```

### Do not change the input before restarting

The position is only a number: "I have already read 2". I tested a list with `a, b, c, d, e, f`. The job failed on `d`. Before the restart, I put a new item at the **beginning**:

```text
written: a, b, b, c, d, e, f
```

`b` was written twice, and the new item was never read. No error appeared.

- **To correct a bad line,** change it in place, without adding or removing lines.
- **To add items,** use another file and a new execution.
- **When reading from a table,** order by a key that does not change.

### When the restart is refused

| Message | Reason | What to do |
|---|---|---|
| `JobInstanceAlreadyCompleteException` | it has already finished well | nothing, or use new parameters |
| `JobExecutionAlreadyRunningException` or `JobRestartException` | the database says that it is still running | if the process died, `jobOperator.recover(execution)`, and then `restart` |
| `StartLimitExceededException` | it passed the `startLimit` of the step | start with new parameters |
| `JobInstance already exists and is not restartable` | the job uses `preventRestart()` | start with new parameters |

**Before using `recover`, confirm that the process has really died.** With two processes running the same job, the data is written twice.

### Two settings that limit the restart

- **`startLimit(3)`** in the step prevents the fourth attempt. After that, this execution can never finish.
- **`preventRestart()`** in the job prevents any restart. Use it when repeating is worse than stopping, such as a payment without an identifier.

## Trade-offs

- **The restart needs the history in a database.** By default, `spring-boot-starter-batch` keeps it only in memory (see `spring-batch-job-repository-database-configuration`).
- **An external effect is not undone.** An e-mail of a chunk that failed will be sent again.
- **Your own reader must save the position.** See `spring-batch-custom-and-service-readers`.
- **Practice the restart before you need it.** Interrupt the job in a test, restart it and compare the totals.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 8, "Implementing bulletproof jobs", section 8.4, "Restart on error", p. 242-250 — doc
- [Spring Batch Reference — Configuring a Step for Restart (allowStartIfComplete, startLimit)](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/restart.html) — doc
- [Spring Batch Reference — Configuring a Job (preventRestart, restartability)](https://docs.spring.io/spring-batch/reference/job/configuring-job.html) — doc
- [Spring Batch API — JobOperator (restart(JobExecution); restart(long) deprecated; recover)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/JobOperator.html) — doc
- [Spring Batch API — ItemStream (org.springframework.batch.infrastructure.item)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/ItemStream.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
