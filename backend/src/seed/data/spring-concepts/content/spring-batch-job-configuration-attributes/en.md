---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Knowing the Job/Step model (covered by `spring-batch-job-model`) is only half the
story — a job also needs to say whether it can be restarted, how new launch
parameters get generated for repeated runs, and whether a launch should be rejected
outright for missing parameters. The book expresses all three as attributes and
child elements of its XML `<job>`/`<step>` vocabulary; today the same three
concerns are expressed as method calls on `JobBuilder`.

## Use Cases

- Marking a one-shot job (e.g., a destructive data-migration job) as
  non-restartable so a second launch attempt fails loudly instead of silently
  re-running destructive work.
- Auto-generating a fresh, always-unique parameter (like a run date) for each new
  launch of a recurring job, without the caller having to compute it themselves.
- Rejecting a job launch immediately — before any step runs — when a required
  parameter (like a `date`) is missing, instead of failing deep inside step logic.

## Deep Dive

I tested each case with Spring Batch 6.1.

### `preventRestart()`: a job that must not continue

```java
@Bean
Job importProducts(JobRepository jobRepository, Step readWrite) {
  return new JobBuilder("importProducts", jobRepository)
      .preventRestart()
      .start(readWrite)
      .build();
}
```

After a failure, starting it again with the same parameters throws `JobRestartException`. **It does not prevent the job from running with other parameters:** in my test, it ran normally. To run a job only once, always use the same parameters.

### `incrementer(...)`: a new parameter for each execution

```java
@Bean
Job importProducts(JobRepository jobRepository, Step readWrite) {
  return new JobBuilder("importProducts", jobRepository)
      .incrementer(new RunIdIncrementer())
      .start(readWrite)
      .build();
}
```

`jobOperator.startNextInstance(job)` calculates the next parameter: `run.id=1`, then `run.id=2`.

**Careful: with an incrementer, your parameters are ignored.** I called `start(job, d=9)` in this job, and it ran with only `run.id=3`. The `d` disappeared. Choose one of the two:

- **You pass the parameters** (the date, the file): do not use an incrementer.
- **You only want to run it again:** use an incrementer and `startNextInstance`.

### `validator(...)`: refuse wrong parameters

```java
DefaultJobParametersValidator validator = new DefaultJobParametersValidator(
    new String[] {"date"},        // required
    new String[] {"productId"});  // optional
```

Give it to the job with `.validator(validator)`. Before the first step:

| Parameters | Result |
|---|---|
| without `date` | `InvalidJobParametersException` |
| `date` and an unknown one | runs, with a warning in the log |
| only `date` | runs |

The second row deserves care. A name with a typing error in an **optional** parameter does not stop the job. For a strict rule, write your own `JobParametersValidator`.

### From the XML of the book

The 2012 book configures this in XML, a format deprecated since version 6.0:

| XML | Java |
|---|---|
| `restartable="false"` | `.preventRestart()` |
| `incrementer="..."` | `.incrementer(...)` |
| `<validator>` | `.validator(...)` |
| `next="..."` | `.next(...)` |
| `parent` and `abstract` | a Java method that you reuse |

## Trade-offs

- **`preventRestart()` moves the work to you.** After a failure, somebody has to fix the data by hand. Prefer steps that can be repeated without damage.
- **`RunIdIncrementer` makes every execution new.** With it, a job never says "already done", and can import the same file twice.
- **Validate in the job only what you can check quickly.** The validator runs before the steps. It is not the place to read the whole file.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", section 3.1, "The Spring Batch XML vocabulary", and section 3.2, "Configuring jobs and steps", p. 53-61 — doc
- [Spring Batch Reference — Configuring a Job (JobBuilder, preventRestart, incrementer, validator)](https://docs.spring.io/spring-batch/reference/job/configuring-job.html) — doc
- [Spring Batch API — JobParametersValidator / DefaultJobParametersValidator](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/core/job/DefaultJobParametersValidator.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
