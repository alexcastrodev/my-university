---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A Spring Batch job is a sequence of steps, but two more concepts make that sequence
useful in production: non-linear flow lets a job branch based on how a step actually
finished (not just "next"), and the JobInstance/JobExecution model gives every run a
strict identity so Spring Batch can tell "the same job, run again" apart from "the
same run, retried after a failure."

## Use Cases

- A job that behaves differently depending on outcome — e.g., skip a reporting step
  if a prior step reported nothing was skipped, but run it if something was.
- Launching the same daily import job with a `date` parameter and being able to
  trust that "June 27" only ever refers to one specific run, no matter how many
  times someone tries to launch it.
- Distinguishing a genuine re-run attempt (should fail, because June 27 already
  completed) from a legitimate retry after a corrupted file was fixed (a new
  execution of the same instance, before it ever completed).

## Deep Dive

### Choosing the path with a decider

This job generates a report only when some item was skipped:

```java
@Bean
JobExecutionDecider skippedDecider() {
  return (jobExecution, stepExecution) ->
      new FlowExecutionStatus(stepExecution.getSkipCount() > 0 ? "SKIPPED" : "CLEAN");
}

@Bean
Job importProducts(JobRepository jobRepository, JobExecutionDecider skippedDecider,
    Step readWrite, Step generateReport, Step sendReport, Step clean) {
  return new JobBuilder("importProducts", jobRepository)
      .start(readWrite)
      .next(skippedDecider).on("SKIPPED").to(generateReport)
      .from(skippedDecider).on("*").to(clean)
      .from(generateReport).next(sendReport).next(clean)
      .end()
      .build();
}
```

`on("SKIPPED")` compares the text that the decider returned. `*` means any other value. I tested it: with skipped items, the four steps ran. Every value needs a path. **Always end with `on("*")`.**

### What identifies an execution

The name of the job and its parameters identify a `JobInstance`. A parameter with `false` is only information, and does not count:

```java
new JobParametersBuilder()
    .addString("date", "2026-12-24")
    .addString("requestedBy", "maria", false)   // false: does not identify
    .toJobParameters();
```

### What happens when you start it again

I tested each case with Spring Batch 6.1:

| Case | Result |
|---|---|
| same parameters, and the previous one finished | `JobInstanceAlreadyCompleteException` |
| same parameters, and the previous one failed | continues from the step that failed |
| only a non-identifying parameter is different | `JobInstanceAlreadyCompleteException` |
| no parameters, for the second time | `JobInstanceAlreadyCompleteException` |

The last row changed. In older versions, a job without parameters could run many times. Put a date or another parameter in every job that repeats.

If the previous execution is still running, the exception is `JobExecutionAlreadyRunningException`. This also happens when the process was killed: the database still says that it is running. I tested this case. First, confirm that the process really stopped. Then:

```java
JobExecution stuck = jobRepository.getLastJobExecution("importProducts", parameters);
jobOperator.recover(stuck);                    // STARTED becomes FAILED
jobOperator.start(importProducts, parameters); // continues from the step that stopped
```

## Trade-offs

- **A parameter marked as non-identifying by mistake blocks the job.** If the date does not identify, tomorrow's execution is seen as the same as today's.
- **A new identifying parameter prevents the restart.** With the current time as a parameter, each start is a new execution, and nothing continues from where it stopped.
- **Many decisions make the job hard to read.** If there are more than two or three, consider separate jobs.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 2, "Spring Batch concepts", sections 2.3.1 (non-linear flow) and 2.3.2 (job instances and executions), p. 44-50 — doc
- [Spring Batch Reference — Controlling Step Flow (conditional flow, JobExecutionDecider)](https://docs.spring.io/spring-batch/reference/step/controlling-flow.html) — doc
- [Spring Batch Reference — Domain Language (JobInstance, JobParameters, identifying flag)](https://docs.spring.io/spring-batch/reference/domain.html) — doc
- [Spring Batch 6.0 Migration Guide — JobLauncher deprecated in favor of JobOperator](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
