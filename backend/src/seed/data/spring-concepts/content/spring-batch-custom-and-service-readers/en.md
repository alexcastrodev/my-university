---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Sometimes the data comes from an API or from a service that already exists, and there is no ready reader. This lesson shows how to write one that continues from where it stopped. It also shows why a reader over a list works on the first day and reads **nothing** on the second.

## Use Cases

- Import data from the paginated API of a partner.
- Reuse a query that a service already does.
- Continue after an error, without asking for everything again.

## Deep Dive

I tested everything with Spring Batch 6.1.

### The contract

`read()` returns one item for each call, and `null` when there are no more. This is all that a reader needs.

### A short list: `ListItemReader`

```java
@Bean
@StepScope
ListItemReader<Product> productReader(ProductService service) {
  return new ListItemReader<>(service.findPending());
}
```

**`@StepScope` is mandatory here.** A reader is a normal bean, and its list ends after the first execution. Without the scope, in an application that stays running:

| Execution | Items read | Status |
|---|---|---|
| first | 2 | `COMPLETED` |
| second | **0** | `COMPLETED` |

The same happens with `ItemReaderAdapter` over an object that keeps the list, as in the 2012 book. With `@StepScope`, the list is loaded again at each execution.

### An API in pages, with restart

`AbstractItemCountingItemStreamItemReader` already counts the items and saves the position. You write only how to read:

```java
class PartnerReader extends AbstractItemCountingItemStreamItemReader<Product> {

  private final PartnerApi api;
  private int page;
  private Iterator<Product> items = Collections.emptyIterator();

  PartnerReader(PartnerApi api) {
    this.api = api;
    setName("partnerReader");
  }

  @Override
  protected Product doRead() {
    if (!items.hasNext()) {
      items = api.page(page++).iterator();
    }
    return items.hasNext() ? items.next() : null;
  }

  @Override
  protected void doOpen() {
    page = 0;
    items = Collections.emptyIterator();
  }

  @Override
  protected void doClose() {}
}
```

I tested it with 50 items, chunks of 8 and an error in the middle:

| Execution | Items written in total |
|---|---|
| first, with the error | 24 |
| restart | 50, without repeating any |
| a new execution | 50 again, from the beginning |

- **`setName`** is necessary: it is the key with which the position is saved.
- **`doOpen`** must return to the beginning. Without this, the second execution would continue from the last page.

### Making the restart faster

By default, the restart reads and discards the items until it reaches the position. In my test, it asked for all the pages again. If the API allows asking for a certain page, write `jumpToItem(int index)` and go directly to it.

### Messages from a queue

`JmsItemReader` reads until the queue is empty. For a continuous flow, a `@JmsListener` is simpler. Use a job only when you want to process everything at a certain time.

## Trade-offs

- **The order must be the same in the restart.** The position is a number. If the API returns the items in another order, some are lost and others repeat. Ask for an order by a fixed field.
- **`ListItemReader` loads everything into memory and does not restart from the middle.** Use it only for small lists.
- **Set a time limit in the HTTP client.** Without one, an API that does not answer leaves the job stuck.
- **First look for a ready reader.** There are readers for files, JSON, XML, JDBC, JPA, MongoDB, Kafka and Redis.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 5, "Reading data", sections 5.6-5.8, "Services as input" / "Reading from JMS" / "Implementing custom readers", p. 151-156 — doc
- [Spring Batch Reference — Creating Custom ItemReaders and ItemWriters](https://docs.spring.io/spring-batch/reference/readers-and-writers/custom.html) — doc
- [Spring Batch 6.0 API — ItemReaderAdapter (org.springframework.batch.infrastructure.item.adapter)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/adapter/ItemReaderAdapter.html) — doc
- [Spring Batch 6.0 API — JmsItemReader (org.springframework.batch.infrastructure.item.jms)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/jms/JmsItemReader.html) — doc
