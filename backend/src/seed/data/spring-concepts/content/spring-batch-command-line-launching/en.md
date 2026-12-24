---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A simple way to run a job is a command: `java -jar`. The process starts, runs the job and ends. This lesson shows how to pass the parameters and how to tell the system if the job failed. A small detail in the `main` method decides whether a failure is seen or not.

## Use Cases

- Run a job with `cron`, Kubernetes or a CI tool.
- Run again, by hand, the import of a certain day.
- Run a second job only when the first one succeeds.

## Deep Dive

I tested everything with Spring Boot 4.2 and Spring Batch 6.1.

### The `main` that shows the failure

```java
public static void main(String[] args) {
  System.exit(SpringApplication.exit(SpringApplication.run(ImportApplication.class, args)));
}
```

The usual `main` has only `SpringApplication.run(...)`. I tested the two with a job that fails:

| `main` | Exit code of a job that failed |
|---|---|
| `SpringApplication.run(...)` | **0: the system thinks that it succeeded** |
| with `System.exit(SpringApplication.exit(...))` | 5 |

Without this line, `cron` and Kubernetes never discover the error.

### Passing parameters

```bash
java -jar import.jar \
  date=2026-12-24,java.time.LocalDate,true \
  requestedBy=maria,java.lang.String,false
```

The format is `name=value,type,identifies`. The last part says whether the parameter identifies the execution.

- **`date=2026-12-24`** also works, but the value is a text. For Spring Batch, it is **another** execution: I ran the same date in the two forms, and the job ran twice.
- **`--date=2026-12-24` does not work.** With two dashes, it is a property of Spring Boot. The job ran without any parameter and without a warning.

### The exit codes

| Code | Meaning |
|---|---|
| 0 | the job finished |
| 5 | the job ran and failed |
| 1 | the job did not start: it had already finished, or the name is wrong |

Any value other than 0 is an error. This is enough to connect two jobs:

```bash
java -jar import.jar date=2026-12-24,java.time.LocalDate,true
if [ $? -eq 0 ]; then
  java -jar report.jar date=2026-12-24,java.time.LocalDate,true
fi
```

### More than one job in the same application

With two jobs, Spring Boot does not start: `Job name must be specified in case of multiple jobs`. Choose one:

```bash
java -jar import.jar --spring.batch.job.name=importProducts date=2026-12-24,java.time.LocalDate,true
```

### Without Spring Boot

`CommandLineJobOperator` does the same, with the same format of parameters. It also has the commands `stop`, `restart` and `recover`. It replaces `CommandLineJobRunner`, deprecated since version 6.0.

## Trade-offs

- **Each run starts the application from zero.** This is good for isolation, and bad for a job that runs every minute.
- **A job with skipped items exits with 0.** If this matters, make the step fail above a limit, or check the history.
- **Do not put a password in the parameters.** They are saved in the database and appear in the list of processes.
- **Connect a few jobs with the exit code.** For a long sequence with conditions, use steps in the same job.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.2, "Launching from the command line", p. 92-97 — doc
- [Spring Batch Reference — Running a Job from the Command Line](https://docs.spring.io/spring-batch/reference/job/running.html) — doc
- [Spring Batch API — CommandLineJobOperator](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/support/CommandLineJobOperator.html) — doc
- [Spring Batch API — Deprecated List (CommandLineJobRunner)](https://docs.spring.io/spring-batch/reference/api/deprecated-list.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
