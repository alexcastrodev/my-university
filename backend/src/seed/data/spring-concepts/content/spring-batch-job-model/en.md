---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

A Spring Batch job has two support parts: the `JobOperator`, which starts the job, and the `JobRepository`, which records what happened. This lesson shows what each one does. It also shows a detail of Spring Boot 4 that makes a job lose its history without any warning.

## Use Cases

- Restart a job from the point where it stopped, without repeating what is ready.
- Know when a job ran, how many items it read and why it failed.
- Prevent the same file from being imported twice.

## Deep Dive

I tested everything with Spring Boot 4.2 and Spring Batch 6.1.

### The parts

| Part | What it does |
|---|---|
| `Job` | the complete process: a sequence of steps |
| `Step` | one phase of the job |
| `JobOperator` | starts, stops and restarts jobs |
| `JobRepository` | records each execution |

```mermaid
flowchart TD
    E["schedule, script or HTTP request"] --> O["JobOperator"]
    O --> R["JobRepository<br/>(records the execution)"]
    O --> J["Job"]
    J --> S1["Step 1"]
    S1 --> S2["Step 2"]
```

Spring Boot creates the two support parts. You inject and use them:

```java
JobExecution execution = jobOperator.start(importProducts,
    new JobParametersBuilder()
        .addString("file", "products-2026-12-24.csv")
        .toJobParameters());
```

Older examples use `JobLauncher.run(...)`. It has been deprecated since version 6.0. `JobOperator.start(...)` receives the same arguments.

### In Spring Boot 4, choose the right starter

| Starter | Where the history stays |
|---|---|
| `spring-boot-starter-batch` | **in memory, even when the application has a database** |
| `spring-boot-starter-batch-jdbc` | in the database |

To restart a job, you need the second one:

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-batch-jdbc</artifactId>
</dependency>
```

I tested a job with two steps, in which the second failed. Then I started it again with the same parameters:

| Repository | Which steps ran the second time |
|---|---|
| database | only the second |
| memory | **both** |

If the first step charges customers, the difference is serious. In memory, the repository also remembers only the last execution. After another one, the job that had already finished ran again without an error.

### Do not use `@EnableBatchProcessing` with Spring Boot

Many examples have this annotation. In Spring Boot, it turns off the automatic configuration. In my test, with the correct starter and a database, adding only this annotation changed the repository to the one in memory, **without an error or a warning.**

If you need it, add `@EnableJdbcJobRepository` too.

### Create the tables

The repository uses tables such as `BATCH_JOB_INSTANCE`. Spring Boot creates them only in an embedded database, such as H2 in memory. In the others, the first job fails, because the table does not exist.

- **In development:** `spring.batch.jdbc.initialize-schema=always`.
- **In production:** put the script in your Flyway or Liquibase migrations. It comes inside `spring-batch-core`, in `org/springframework/batch/core/`, with one file for each database.

### Divide the job into steps

Prefer "unzip, import, clean" to one step that does everything. After an error, the restart skips the steps that have finished. Each step can also be tested alone.

The path can change according to the result of a step. See `spring-batch-job-instance-execution-flow`.

## Trade-offs

- **The history in memory is only for jobs that can run again from the beginning.** It is simpler, because it does not need tables. An example is a job that only generates a report.
- **Use the same database for the history and for your data.** In this way, both are saved in the same transaction. With two databases, an error between the two commits leaves the history different from the data.
- **The tables grow.** Spring Batch does not delete old executions. Plan a cleaning.

## Documentation Links

- [Spring Batch in Action (Manning, 2012) — Chapter 1, "Introducing Spring Batch", p. 26-31, and Chapter 2, "Spring Batch concepts", p. 32-43](https://www.manning.com/books/spring-batch-in-action) — doc
- [Spring Batch Reference — Configuring a JobRepository](https://docs.spring.io/spring-batch/reference/job/configuring-repository.html) — doc
- [Spring Batch Reference: Configuring a JobOperator](https://docs.spring.io/spring-batch/reference/job/configuring-operator.html)
- [Spring Boot Reference — Spring Batch](https://docs.spring.io/spring-boot/reference/io/spring-batch.html) — doc
- [Spring Batch 5.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-5.0-Migration-Guide) — doc
- [Spring Batch 6.0 Migration Guide — JobLauncher deprecated in favor of JobOperator](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
