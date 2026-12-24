---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

An application that is already running can start a job when it receives an HTTP request. This lesson shows a complete controller: it starts the job, answers immediately and lets the caller follow the progress.

## Use Cases

- An "import now" button on an administration page.
- Another system that asks for a job when a file is ready.
- Show the user whether the import has finished.

## Deep Dive

I tested everything with Spring Boot 4.2 and Spring Batch 6.1.

### Two settings before the code

```properties
spring.batch.job.enabled=false
```

Without this property, Spring Boot runs the job each time that the application starts. And the job must run in another thread, with `@BatchTaskExecutor` (see `spring-batch-job-launcher-api-and-async-launching`). Without it, the request waits for the entire job.

### The controller

```java
@RestController
class ImportController {

  record Execution(long id, BatchStatus status) {
    static Execution of(JobExecution e) { return new Execution(e.getId(), e.getStatus()); }
  }

  private final JobOperator jobOperator;
  private final JobRepository jobRepository;
  private final Job importProducts;

  ImportController(JobOperator jobOperator, JobRepository jobRepository, Job importProducts) {
    this.jobOperator = jobOperator;
    this.jobRepository = jobRepository;
    this.importProducts = importProducts;
  }

  @PostMapping("/imports/{date}")
  @ResponseStatus(HttpStatus.ACCEPTED)
  Execution start(@PathVariable LocalDate date) throws Exception {
    return Execution.of(jobOperator.start(importProducts, new JobParametersBuilder()
        .addLocalDate("date", date)
        .toJobParameters()));
  }

  @GetMapping("/executions/{id}")
  Execution status(@PathVariable long id) {
    JobExecution execution = jobRepository.getJobExecution(id);
    if (execution == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }
    return Execution.of(execution);
  }

  @ExceptionHandler(JobInstanceAlreadyCompleteException.class)
  @ResponseStatus(HttpStatus.CONFLICT)
  void alreadyImported() {}
}
```

| Request | Answer |
|---|---|
| `POST /imports/2026-12-24` | `202`, with `{"id":1,"status":"STARTING"}` |
| `GET /executions/1` | `200`, with the current status |
| `POST` for the same day, after it has finished | `409` |
| `GET` for an execution that does not exist | `404` |

`202` means "accepted, but not ready". The caller asks again with the `id`.

### Do not return `JobExecution`

It has a reference to `JobInstance`, which has a reference back to the executions. When I returned the object directly, the answer was a `200` with 14 KB of **broken JSON**, and the error appeared only in the log. Return a small record, as above.

### Choose the job in the code

Old examples receive the name of the job in the URL and start any one. With this, a user can start a job that you did not want to offer. Create a route for each job. Spring also validates the parameters for you: a wrong date gives `400`.

## Trade-offs

- **Protect the route.** Starting a job uses CPU, memory and the database. Require authentication and a specific permission.
- **Use `POST`, not `GET`.** Browsers and link previews open `GET` addresses by themselves.
- **The job shares the server with the users.** If it is heavy, let the request only record the order, and run the job in another process.
- **A deploy interrupts the job.** See `spring-batch-stopping-jobs-gracefully`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.4, "Launching from a web application", p. 103-109 — doc
- [Spring Boot Reference — Spring Batch (auto-configuration & running a Job on startup)](https://docs.spring.io/spring-boot/reference/io/spring-batch.html) — doc
- [Spring Batch 6.0 API — JobOperator (start(Job, JobParameters); JobLauncher deprecated)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/core/launch/JobOperator.html) — doc
