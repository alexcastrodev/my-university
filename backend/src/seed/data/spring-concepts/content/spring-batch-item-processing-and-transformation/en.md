---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A processor receives an item and returns another one, transformed. It seems simple, but Spring Batch can call it **more than once for the same item.** This lesson shows how this can corrupt prices without any error, and how to make a slow processor 15 times faster.

## Use Cases

- Convert the data of a partner to the format of your application.
- Complete each item with information from an API.
- Discover why a step takes hours.

## Deep Dive

I tested everything with Spring Batch 6.1 and PostgreSQL 17.

### A processor is a function

```java
ItemProcessor<PartnerProduct, Product> processor =
    partner -> new Product(partner.code(), partner.unitPrice());
```

The two types can be different. The writer receives the second one.

### Return a new object, do not change the one you received

This processor doubles the price in the item itself:

```java
ItemProcessor<Product, Product> wrong = product -> {
  product.setPrice(product.getPrice() * 2);
  return product;
};
```

I ran it with 5 items that cost 100, `skip` turned on and an error in the writer for item 3:

| Item | Expected | Written |
|---|---|---|
| 1, 2, 4 and 5 | 200 | **400** |
| 3 | skipped | skipped |

The job finished as `COMPLETED`. When the writer fails, Spring Batch processes the items of the chunk again, one by one, to discover which one is bad. As the object was the same, the price doubled twice.

A retry in the processor has the same effect: if it fails after changing the item, the second attempt starts from the changed value.

With a new object, the result does not depend on the number of calls:

```java
record Product(int id, int price) {}

ItemProcessor<Product, Product> right =
    product -> new Product(product.id(), product.price() * 2);
```

A record helps, because it does not have a `setPrice` to call by mistake.

### A query for each item is expensive

I needed the code of the store for 20,000 products:

| Where | Queries | Time |
|---|---|---|
| in the processor, one for each item | 20,000 | 3.7 s |
| in the writer, one for each chunk of 500 | 40 | 0.1 s |

The processor sees one item at a time. The writer sees the entire chunk, and can use `where id in (:ids)`. Better still, when possible, is a `join` in the query of the reader.

### Slow calls: process in parallel

When the processor waits for an API, use several threads:

```java
var executor = new SimpleAsyncTaskExecutor("process-");
executor.setVirtualThreads(true);
executor.setConcurrencyLimit(20);

new StepBuilder("enrich", jobRepository)
    .<Product, Product>chunk(50)
    .transactionManager(transactionManager)
    .reader(reader)
    .processor(callPartner)
    .writer(writer)
    .taskExecutor(executor)
    .build();
```

With 200 items and calls of 50 ms:

| | Time |
|---|---|
| one thread | 11.3 s |
| 20 virtual threads | 0.7 s |

The items arrived at the writer in the original order, and none was repeated. Only the processor runs in parallel.

## Trade-offs

- **In parallel, the processor runs in another thread.** It does not participate in the transaction of the chunk, and must not keep values in fields.
- **The limit protects the other side.** 20 simultaneous calls can already be too many for the API of a partner.
- **The processor can be repeated.** Do not send an e-mail or charge a card in it. Leave this for the writer (see `spring-batch-advanced-item-writers`).
- **If the processor does nothing, do not write one.** It is optional.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 7, "Processing data", sections 7.1-7.2, "Processing items" / "Transforming items", p. 194-208 — doc
- [Spring Batch Reference — Item processing (`ItemProcessor`)](https://docs.spring.io/spring-batch/reference/processor.html) — doc
- [Spring Batch 6.0.4 API — `org.springframework.batch.infrastructure.item.ItemProcessor`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/ItemProcessor.html) — doc
- [Spring Batch 6.0 Migration Guide (`infrastructure` package relocation; `batch:` XML deprecated)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
