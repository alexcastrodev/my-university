---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Several steps often repeat the same configuration. In Java, put what is common in a method. In old XML projects, `abstract` and `parent` do this. This lesson shows the two, so that you can write new code and convert old code.

## Use Cases

- Use the same limit and the same listener in all the steps.
- Read an XML job from an old project.
- Convert this job to Java without losing a listener.

## Deep Dive

I tested the Java code with Spring Batch 6.1.

### In Java: a method with what is common

```java
private StepBuilder commonStep(String name, JobRepository jobRepository) {
  return new StepBuilder(name, jobRepository)
      .startLimit(5)
      .listener(durationListener);
}

@Bean
Step importProducts(JobRepository jobRepository, PlatformTransactionManager transactionManager,
    ItemReader<Product> reader, ItemWriter<Product> writer) {
  return commonStep("importProducts", jobRepository)
      .<Product, Product>chunk(100)
      .transactionManager(transactionManager)
      .reader(reader)
      .writer(writer)
      .build();
}
```

Each step calls the method and adds the rest. If the common part changes, you change only one place.

Listeners are **added**: in my test, the one from the method and the one from the step were both called.

### In XML: `abstract` and `parent`

This format has been deprecated since version 6.0:

```xml
<step id="parentStep" abstract="true">
  <tasklet start-limit="5">
    <chunk commit-interval="100"/>
  </tasklet>
</step>

<step id="importProducts" parent="parentStep">
  <tasklet>
    <chunk reader="reader" writer="writer" commit-interval="15"/>
  </tasklet>
</step>
```

- **`abstract="true"`** is only a model, and does not run.
- **`parent`** copies the configuration of the model. What the child writes wins: here, the chunk has 15 items.

### Converting from XML to Java

| XML | Java |
|---|---|
| `abstract="true"` | a private method that returns the `StepBuilder` |
| `parent="parentStep"` | a call to this method |
| `<listeners merge="true">` | the normal behavior of `.listener(...)` |
| `<listeners>` without `merge` | do not use the common method: in the XML, the list of the child **replaces** that of the parent |

The last row is the easiest to miss. Look for `merge` before you convert: without it, a listener of the parent did not run in the XML, and now would start to run.

### Two options worth sharing

| Option | Effect in a restart |
|---|---|
| `.startLimit(5)` | allows the step to start at most 5 times for the same instance |
| `.allowStartIfComplete(true)` | runs the step again, even if it has already finished |

With `startLimit(2)`, the third attempt ended with `StartLimitExceededException`. With `allowStartIfComplete(true)`, the first step ran again in every restart. Use it only in steps that can be repeated, such as a validation.

## Trade-offs

- **Share little.** A method with ten parameters is harder to read than two complete steps.
- **Keep the size of the chunk in each step.** The ideal value depends on the data of that step.
- **Do not convert everything at once.** Convert one job at a time, and compare the number of items read and written before and after.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", section 3.4.4, "Configuration inheritance", p. 83-86 — doc
- [Spring Batch Reference — Inheriting from a Parent Step](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/inheriting-from-parent.html) — doc
- [Spring Batch Reference — Configuring a Step (StepBuilder)](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/configuring.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
