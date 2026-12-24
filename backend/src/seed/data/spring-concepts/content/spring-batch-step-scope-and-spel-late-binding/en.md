---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A normal bean is created when the application starts. But the name of the file to import is only known when the job starts. `@StepScope` creates the bean at the start of the step, when the parameters already exist.

## Use Cases

- Read a file whose name arrives as a parameter of the job.
- Pass a value from one step to the next.
- Use the same step for different dates or regions.

## Deep Dive

I tested everything with Spring Batch 6.1 and Spring Boot 4.2.

### Receiving a parameter

```java
@Bean
@StepScope
FlatFileItemReader<String> fileReader(@Value("#{jobParameters['input.file']}") String file) {
  return new FlatFileItemReaderBuilder<String>()
      .name("fileReader")
      .resource(new FileSystemResource(file))
      .lineMapper(new PassThroughLineMapper())
      .build();
}
```

The expression between `#{ }` is evaluated at the start of the step. In my test, the application started without creating the reader. It was created only when the step ran, with the file of that execution. Spring Boot already registers this scope.

### Return the class, not the interface

This detail costs hours. **Declare the method with the concrete type,** `FlatFileItemReader<String>`. With `ItemReader<String>`, the same code compiled and failed when it ran:

```text
ReaderNotOpenException: Reader must be open before it can be read.
```

With `@StepScope`, Spring Batch receives a proxy, a stand-in object with the declared type. The `ItemReader` interface does not have the `open` method, so nobody opens the file.

### What you can read

| Expression | Content |
|---|---|
| `#{jobParameters['x']}` | parameters given at the start of the job |
| `#{jobExecutionContext['x']}` | values saved by earlier steps |
| `#{stepExecutionContext['x']}` | values of this step, used in partitions |
| `#{stepExecution.stepName}` | data of the execution |

### Passing a value between steps

The first step saves it in the context of the job, and the second receives it:

```java
@Bean
Step count(JobRepository jobRepository) {
  return new StepBuilder("count", jobRepository)
      .tasklet((contribution, context) -> {
        context.getStepContext().getStepExecution().getJobExecution()
            .getExecutionContext().putInt("total", 42);
        return RepeatStatus.FINISHED;
      })
      .build();
}

@Bean
@StepScope
Tasklet report(@Value("#{jobExecutionContext['total']}") Integer total,
               @Value("#{jobParameters['day']}") LocalDate day) {
  return (contribution, context) -> {
    log.info("{} items on {}", total, day);      // 42 items on 2026-12-24
    return RepeatStatus.FINISHED;
  };
}
```

A date parameter arrives already as a `LocalDate`, when you add it with `addLocalDate`.

## Trade-offs

- **A wrong name gives `null`, not an error.** Without the parameter, my reader was created with `null`, and the step failed with `Path must not be null`. Use a `validator` in the job to refuse the start (see `spring-batch-job-configuration-attributes`).
- **It is one instance for each step, not for each item.** Data kept in a field continues until the end of the step.
- **Keep small values in the context.** It is saved in the database. For a large list, save a file or a table, and pass only the name.
- **In old XML projects,** the equivalent is `scope="step"`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", sections 3.4.1-3.4.2, p. 75-78 — doc
- [Spring Batch Reference — Late Binding of Job and Step Attributes](https://docs.spring.io/spring-batch/reference/step/late-binding.html) — doc
- [Spring Batch API — StepScope](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/core/scope/StepScope.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
