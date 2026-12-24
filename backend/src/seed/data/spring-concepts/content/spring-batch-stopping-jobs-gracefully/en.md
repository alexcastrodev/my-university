---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

To stop a job well is to let it finish what it has started, and to continue later from the same point. This lesson shows how to do this, and three surprises: the status `STOPPED` can appear while the job is **still working**, a badly written stop can make the next execution do nothing, and a simple deploy leaves the job stuck.

## Use Cases

- Stop an import that is making the database slow.
- Deploy a new version while a job is running.
- Stop a step when the disk is almost full.

## Deep Dive

I tested everything with Spring Batch 6.1 and Spring Boot 4.2.

### Asking for the stop

```java
JobExecution execution = jobRepository.getJobExecution(id);
jobOperator.stop(execution);       // asks for the stop
jobOperator.restart(execution);    // later: continues from where it stopped
```

A chunk step stops between two chunks. In my test, it stopped with 30 items written. After the restart, there were 80, without repeating or losing any.

### `STOPPED` does not mean that it has stopped

In a `Tasklet` with a long loop, Spring Batch cannot interrupt your code. But **the database showed `STOPPED` in 0.1 second, and the tasklet continued to work.** I called `restart` at this moment, and the two ran at the same time.

Your tasklet needs to know about the stop. Implement `StoppableTasklet`:

```java
class ImportPages implements StoppableTasklet {

  private volatile boolean stopped;

  @Override
  public RepeatStatus execute(StepContribution contribution, ChunkContext context)
      throws Exception {
    for (int page = 0; page < 60 && !stopped; page++) {
      importPage(page);
    }
    return RepeatStatus.FINISHED;
  }

  @Override
  public void stop() {
    stopped = true;
  }
}

@Bean
@StepScope
ImportPages importPages() {
  return new ImportPages();
}
```

Two details are mandatory. I discovered each one with a test that failed:

- **The `Job` must be a bean.** `stop` looks for the job by its name in the registry of Spring. With a job created inside a method, `stop()` of the tasklet was never called.
- **Use `@StepScope`.** Without it, the same object serves all the executions, and `stopped` continues `true`. The next execution finished as `COMPLETED` **without importing anything.**

If your code can be divided, there is a simpler option: do one page for each call and return `RepeatStatus.CONTINUABLE`. Spring Batch checks the stop between the calls.

### In a deploy

When the server receives the signal to end (`SIGTERM`), nobody stops the jobs. I tested it with a job running:

| | Status in the database | Restart |
|---|---|---|
| without any care | `STARTED`, forever | `JobRestartException`, until you call `recover` |
| with the class below | `STOPPED` | continued from where it stopped |

```java
@Service
class JobStarter {

  private final JobOperator jobOperator;
  private final Set<JobExecution> started = ConcurrentHashMap.newKeySet();

  JobStarter(JobOperator jobOperator) { this.jobOperator = jobOperator; }

  JobExecution start(Job job, JobParameters parameters) throws Exception {
    started.removeIf(execution -> !execution.isRunning());
    JobExecution execution = jobOperator.start(job, parameters);
    started.add(execution);
    return execution;
  }

  @EventListener(ContextClosedEvent.class)
  void stopAll() throws Exception {
    for (JobExecution execution : started) {
      if (execution.isRunning()) {
        jobOperator.stop(execution);
      }
    }
  }
}
```

It stops only the jobs **started by this server.** Do not use `findRunningJobExecutions` for this: it returns the jobs of all the servers.

If the process was killed without a warning, use `jobOperator.recover(execution)` and then `restart`.

### Stopping from the inside

```java
class StopWhenFull implements ItemReadListener<Product>, StepExecutionListener {

  private StepExecution stepExecution;

  @Override
  public void beforeStep(StepExecution stepExecution) { this.stepExecution = stepExecution; }

  @Override
  public void afterRead(Product item) {
    if (diskIsAlmostFull()) {
      stepExecution.setTerminateOnly();
    }
  }
}
```

I tested it with chunks of 10 and the stop at item 25: the step wrote 30 and ended as `STOPPED`. The chunk that had started was completed. In a tasklet, call the same method in `context.getStepContext().getStepExecution()`.

## Trade-offs

- **`setTerminateOnly()` is better than an exception.** An exception marks the job as `FAILED`, and a step that skips errors can ignore it.
- **Large chunks take longer to stop.** The current one always ends first.
- **`abandon` is final.** The execution cannot be restarted. Use it only when you do not want to continue.
- **Kubernetes waits 30 seconds** before it kills the process. If a chunk takes longer, increase `terminationGracePeriodSeconds`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.5, "Stopping jobs gracefully", p. 109-116 — doc
- [Spring Batch Reference — Running a Job (`JobOperator`)](https://docs.spring.io/spring-batch/reference/job/running.html) — doc
- [Spring Batch Reference — Controlling Step Flow (`BatchStatus`: `STOPPING`/`STOPPED`)](https://docs.spring.io/spring-batch/reference/step/controlling-flow.html) — doc
- [Spring Batch API — `JobOperator` (`stop(JobExecution)`; `stop(long)` deprecated for removal)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/JobOperator.html) — doc
- [Spring Batch API — `StepExecution.setTerminateOnly()`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/StepExecution.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
