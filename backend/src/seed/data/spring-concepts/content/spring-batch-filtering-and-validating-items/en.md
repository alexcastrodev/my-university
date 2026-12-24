---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Not every item that was read should be written. Some are not necessary, others are wrong. Spring Batch treats the two cases differently: it **filters** the first ones and **skips** the second ones. This lesson shows how to do each one, and three mistakes that let wrong data pass or disappear.

## Use Cases

- Ignore products that have already been imported.
- Refuse a negative price, and record that this happened.
- Stop the job when there are too many wrong items.

## Deep Dive

I tested everything with Spring Batch 6.1.

### Filter: return `null`

```java
ItemProcessor<Product, Product> onlyNew =
    product -> alreadyImported(product) ? null : product;
```

The item does not go to the writer, and nothing else happens. It is the normal path for something that is correct but not necessary.

### Skip: throw an exception

A wrong item must give an error. The simplest way is to use the annotations of Bean Validation:

```java
public record Product(String id, @NotNull @Positive BigDecimal price) {}

@Bean
BeanValidatingItemProcessor<Product> validateProduct() {
  return new BeanValidatingItemProcessor<>();
}
```

By default, the first invalid item makes the step fail. To accept some of them, set a limit:

```java
new StepBuilder("import", jobRepository)
    .<Product, Product>chunk(100)
    .transactionManager(transactionManager)
    .reader(reader)
    .processor(validateProduct)
    .writer(writer)
    .faultTolerant()
    .skip(ValidationException.class)
    .skipLimit(50)
    .build();
```

### Compare the two

I tested with 3 products: one valid, one with a negative price and one without a price.

| Configuration | Status | Counted as |
|---|---|---|
| default | `FAILED` | nothing |
| with `skip(ValidationException.class)` | `COMPLETED` | 2 skipped, 1 written |
| with `setFilter(true)` | `COMPLETED` | 2 filtered, 1 written |

Prefer `skip` for wrong data. It has a limit, and calls the `SkipListener`, where you record the item. With `setFilter(true)`, 100% of the file can be wrong, and the job finishes with success.

### Three mistakes

- **`@Min(0)` accepts `null`.** I tested it: the product without a price was written. Almost all the annotations ignore `null`. Add `@NotNull`.
- **Creating the processor with `new`, outside a bean, fails.** The error is `NullPointerException: ... "this.validator" is null`. Declare a `@Bean`, or call `afterPropertiesSet()`.
- **Missing dependency.** You need `spring-boot-starter-validation`.

### Several rules in sequence

```java
new CompositeItemProcessor<Product, StoreProduct>(List.of(validateProduct, onlyNew, toStoreProduct));
```

Each processor receives the result of the previous one. If one returns `null`, the next ones are not called. Put first what is cheap and removes more items.

## Trade-offs

- **`COMPLETED` does not mean that everything was written.** Compare the numbers: read = written + filtered + skipped. Create an alert for when the skipped ones go up.
- **The writer can receive an empty chunk.** When all the items are filtered, it is called with zero items. A query with `in ()` would fail.
- **A query for each item is slow.** To ignore existing rows, `on conflict do nothing` does the same in the database (see `spring-batch-database-item-writers`).
- **The validation of the item does not replace the constraints of the table.** Other programs write to the same database.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 7, "Processing data", sections 7.3-7.4, "Filtering and validating items" / "Chaining item processors", p. 208-221 — doc
- [Spring Batch Reference — Item processing (filtering & validating input)](https://docs.spring.io/spring-batch/reference/processor.html) — doc
- [ValidatingItemProcessor — Spring Batch 6.0.x Javadoc (filter flag, infrastructure package)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/validator/ValidatingItemProcessor.html) — doc
- [BeanValidatingItemProcessor — Spring Batch 6.0.x Javadoc (JSR-303 / Jakarta Bean Validation)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/validator/BeanValidatingItemProcessor.html) — doc
- [Spring Batch 6.0 Migration Guide — package relocation & XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
