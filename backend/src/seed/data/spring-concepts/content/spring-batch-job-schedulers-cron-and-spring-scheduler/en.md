---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Spring Batch does not decide **when** a job runs. Something outside it does: `cron`, Kubernetes, or `@Scheduled` inside the application. This lesson compares the options and shows the problems of the last one when there is more than one task or more than one server.

## Use Cases

- Import a file every day at 4 in the morning.
- Choose between a separate process and the application that is already running.
- Prevent a slow job from delaying the others.

## Deep Dive

### Which one to choose

| | `cron` or Kubernetes `CronJob` | `@Scheduled` |
|---|---|---|
| Where it runs | a new process each time | in the application that is already running |
| Start | slow: starts everything | immediate |
| Several servers | runs once | **runs once in each server** |
| Application stopped at the time | runs anyway | does not run, and nobody warns |
| Memory | only of the job | shared with the application |

For a daily job, prefer the first. Use the second for small and frequent tasks.

### Outside the application: Kubernetes

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: import-products
spec:
  schedule: "0 4 * * *"
  timeZone: Europe/Lisbon
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      backoffLimit: 2
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: import
              image: registry.example.com/import:1.0
```

- **`concurrencyPolicy: Forbid`** does not start a new one while the previous is running.
- **`backoffLimit`** tries again after a failure. For this, the application must exit with an error code (see `spring-batch-command-line-launching`).

With `cron` in Linux, the line runs the same `java -jar`.

### Inside the application: `@Scheduled`

```java
@Component
class ImportSchedule {

  private final JobOperator jobOperator;
  private final Job importProducts;

  ImportSchedule(JobOperator jobOperator, Job importProducts) {
    this.jobOperator = jobOperator;
    this.importProducts = importProducts;
  }

  @Scheduled(cron = "0 0 4 * * *", zone = "Europe/Lisbon")
  void run() throws Exception {
    jobOperator.start(importProducts, new JobParametersBuilder()
        .addLocalDate("date", LocalDate.now())
        .toJobParameters());
  }
}
```

Put `@EnableScheduling` in a configuration class. The first field of the expression is the **seconds**, which does not exist in the `cron` of Linux.

The date as a parameter helps: if the method runs twice on the same day, the second receives `JobInstanceAlreadyCompleteException`.

### A slow task delays the others

By default, Spring Boot uses **one thread** for all the scheduled tasks. I tested, for 5 seconds, a task that takes 3 seconds and a short one. Both were configured to run every second:

| Configuration | Short task | Slow task |
|---|---|---|
| default | 2 times | 2 times |
| `spring.threads.virtual.enabled=true` | 6 times | 6 times, **one on top of the other** |

- **In the default,** the short one waited for the slow one. Increase the number of threads with `spring.task.scheduling.pool.size`.
- **With virtual threads,** nobody waits, but the slow one starts again before it finishes. If this is a problem, use `fixedDelay`, which counts from the end of the previous one.

### Several servers

With three servers, `@Scheduled` fires in all three. In the first execution, the database lets only one run. In a restart, it does not. See the lock in `spring-batch-job-repository-database-configuration`.

## Trade-offs

- **Monitor the job that did not run.** No option warns you by itself. Create an alert such as "no success since yesterday".
- **Avoid the hour when the clock changes.** In many countries, between 1 and 3 in the morning, a time can happen twice or not happen. Always declare the time zone.
- **`LocalDate.now()` makes it harder to repeat a day.** To import yesterday's file again, you need another way to start the job with the date that you want.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.3, "Job schedulers", p. 98-104 — doc
- [Spring Framework Reference — Task Execution and Scheduling](https://docs.spring.io/spring-framework/reference/integration/scheduling.html) — doc
- [Spring Batch Reference — Running a Job from the Command Line](https://docs.spring.io/spring-batch/reference/job/running.html) — doc
- [Kubernetes Documentation — CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/) — doc
