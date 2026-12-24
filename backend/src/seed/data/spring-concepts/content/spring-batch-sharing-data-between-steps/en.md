---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

One step creates an identifier, and the next one needs it. A field in a class seems enough, but it is lost when the job is restarted. This lesson shows where to keep this value, so that it survives a restart, and what should not be kept there.

## Use Cases

- Create the record of an import and use its `id` in the following steps.
- Pass the name of a downloaded file to the step that reads it.
- Continue after a restart with the same values.

## Deep Dive

I tested everything with Spring Batch 6.1.

### Write in the context of the job

```java
@Bean
Step createImport(JobRepository jobRepository, ImportService service) {
  return new StepBuilder("createImport", jobRepository)
      .tasklet((contribution, context) -> {
        contribution.getStepExecution().getJobExecution().getExecutionContext()
            .putString("importId", service.create());
        return RepeatStatus.FINISHED;
      })
      .build();
}
```

The `ExecutionContext` is a map that Spring Batch saves in the database. There are two:

| Context | Who sees it |
|---|---|
| of the step | only the step, also in the restart |
| of the **job** | all the following steps |

### Read in the next step

```java
@Bean
@StepScope
JdbcBatchItemWriter<Product> productWriter(DataSource dataSource,
    @Value("#{jobExecutionContext['importId']}") String importId) {
  return new JdbcBatchItemWriterBuilder<Product>()
      .dataSource(dataSource)
      .sql("insert into product (id, name, import_id) values (:id, :name, :importId)")
      .itemSqlParameterSourceProvider(product -> new MapSqlParameterSource()
          .addValue("id", product.id())
          .addValue("name", product.name())
          .addValue("importId", importId))
      .build();
}
```

`@StepScope` is mandatory. It makes Spring create the object when the step starts, and at that moment the value already exists.

### It survives the restart

I made the second step fail and restarted the job. The first did not run again, and the second received the same value, `abc-123`. With a field in a class, a new process would receive `null`.

### The most common mistake

If the value is written in the context of the **step**, the next one receives `null`. There is no error. I tested the three forms:

| Where it was written | What the next step received |
|---|---|
| context of the job | `abc-123` |
| context of the step | `null` |
| context of the step, with the listener below | `abc-123` |

```java
var promotion = new ExecutionContextPromotionListener();
promotion.setKeys(new String[] {"importId"});
```

This listener copies the keys to the job when the step finishes well. It is useful when the class of the step should not know the job, or for a value that a chunk step calculates little by little.

### What can be kept

A text, a number and a date work. An object of your own must implement `Serializable`:

```text
IllegalArgumentException: Value: [Meta[id=x]] must be serializable.
```

Even so, prefer simple values. The object is saved in a binary format, and a change in the class can prevent an old restart.

## Trade-offs

- **Keep the address, not the content.** Save the path of the file or the `id`, never a list of items. The context is written in the database many times.
- **If the value is known before the start, use a parameter of the job.** It appears in the history and identifies the execution.
- **The keys are global in the job.** Two steps that use `id` overwrite each other. Use complete names, such as `importId`.
- **Do not save a password.** The table of the context is readable by anyone who has access to the database.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 10, "Controlling execution", sections 10.3-10.5, "Sharing data between steps" / "Externalizing flow definitions" / "Stopping a job execution", p. 287-304 — doc
- [Spring Batch Reference — Passing Data to Future Steps (`ExecutionContext`, `ExecutionContextPromotionListener`)](https://docs.spring.io/spring-batch/reference/common-patterns.html) — doc
- [Spring Batch Reference — Late Binding of Job and Step Attributes (`@StepScope`, `#{jobExecutionContext[...]}`)](https://docs.spring.io/spring-batch/reference/step/late-binding.html) — doc
- [Spring Batch Reference — Controlling Step Flow (externalizing flows, `FlowStep`/`JobStep`, `end`/`fail`/`stop`)](https://docs.spring.io/spring-batch/reference/step/controlling-flow.html) — doc
- [Spring Batch API — `ExecutionContextPromotionListener` (`org.springframework.batch.core.listener`)](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/core/listener/ExecutionContextPromotionListener.html) — doc
- [Spring Batch 6.0 Migration Guide (XML namespace deprecation; `ExecutionContext` → `org.springframework.batch.infrastructure.item`)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
