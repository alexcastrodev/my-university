---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A job can choose the next step according to the result of the previous one. This lesson shows how, and a danger that is in many examples: when you say what to do in case of failure, **the job that failed can finish as `COMPLETED`**, and cannot be restarted.

## Use Cases

- Finish early when there is no file to import.
- Send a report when the import fails.
- Skip a step that is not necessary today.

## Deep Dive

I tested everything with Spring Batch 6.1.

### Without conditions, the failure is already treated well

`.start(prepare).next(load).next(clean)` stops at the first step that fails. The job becomes `FAILED`, and the restart continues from `load`. For most jobs, this is what you want.

### The common example that hides the failure

```java
.start(prepare).next(load)
.on("FAILED").to(report)
.from(load).on("*").to(clean)
.from(report).next(clean)
.end()
```

It seems right: if `load` fails, make a report and clean. I ran it with a `load` that fails:

| Flow | Status of the job | Restart |
|---|---|---|
| without conditions | `FAILED` | runs `load` and `clean` |
| the example above | **`COMPLETED`** | **refused: it has already finished** |
| the same, with `.from(report).on("*").fail()` | `FAILED` | **does not run anything**, and fails again |
| `.on("FAILED").fail()`, without the report | `FAILED` | runs `load` and `clean` |

When you write `on("FAILED")`, Spring Batch understands that the failure has been solved. The status of the job becomes that of the **last** step. In the third case, the restart finds `report` as the last step, which has already finished, and has nothing to do.

### To react to a failure, use a listener

```java
@Bean
Job importProducts(JobRepository jobRepository, Step prepare, Step load, Step clean,
    ReportOnFailure reportOnFailure) {
  return new JobBuilder("importProducts", jobRepository)
      .listener(reportOnFailure)
      .start(prepare)
      .next(load)
      .next(clean)
      .build();
}

@Component
class ReportOnFailure implements JobExecutionListener {
  @Override
  public void afterJob(JobExecution execution) {
    if (execution.getStatus() == BatchStatus.FAILED) {
      sendReport(execution);
    }
  }
}
```

The report is sent, the job continues `FAILED`, and the restart works. I tested it.

### When conditions are the right choice

Use them for a normal result with two possible paths. For example, there is no file today:

```java
.tasklet((contribution, context) -> {
  if (Files.notExists(input)) {
    contribution.setExitStatus(new ExitStatus("NO INPUT"));
  }
  return RepeatStatus.FINISHED;
})
```

```java
.start(check)
.on("NO INPUT").end()
.from(check).on("FAILED").fail()
.from(check).on("*").to(load)
.end()
```

`end()` finishes the job as `COMPLETED`. `on` compares the **exit code** of the step, which is a text that you can choose. It is different from the status, which is always one of the values of `BatchStatus`.

### Three rules for the conditions

- **`*` includes `FAILED`.** With only `.on("*").to(clean)`, a step that failed continued to `clean`, and the job finished as `COMPLETED`. Always write `.on("FAILED").fail()`.
- **Every result needs a path.** If none matches, the job fails with `Next state not found in flow`.
- **The order does not matter.** The most specific pattern wins.

## Trade-offs

- **A typing error in the code is not detected.** `"NO INPUT"` and `"NO_INPUT"` are different, and the compiler does not warn. Use a constant.
- **Test the failure, not only the success.** Make each step fail in a test, and check the status of the job and the restart.
- **Many conditions make a job difficult to understand.** Consider two jobs, or an `if` inside a step.
- **For a decision that does not belong to a step,** there is `JobExecutionDecider`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 10, "Controlling execution", sections 10.1-10.2, "A complex flow…" / "Driving the flow of a job", p. 278-287 — doc
- [Spring Batch Reference — Controlling Step Flow (Batch Status vs. Exit Status, conditional flow, JobExecutionDecider)](https://docs.spring.io/spring-batch/reference/step/controlling-flow.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecated in favor of Java configuration](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
