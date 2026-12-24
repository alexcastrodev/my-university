---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Understand Spring Batch's chunk-oriented processing model — an `ItemReader` feeds items into fixed-size, transactional chunks that an `ItemWriter` commits together — and the domain model that tracks a batch run (`Job`, `Step`, `JobInstance`, `JobExecution`, `StepExecution`, `JobRepository`), plus how a job is assembled today with `JobBuilder`/`StepBuilder` instead of the now-deprecated XML batch namespace.

## Use Cases

- Importing a large flat file into a database in fixed-size transactional chunks, instead of one giant transaction for the whole file or a commit per row.
- Running a non-read-write unit of work — decompressing an archive, cleaning up a directory — as a step that doesn't fit the reader/processor/writer shape, via a `Tasklet`.
- Telling apart "did today's import already run" from "how many times did we attempt it": `JobInstance` identity comes from the job's name plus its identifying `JobParameters`, while every attempt (including retries after a failure) gets its own `JobExecution`.
- Deciding the commit interval (chunk size) for a step based on the trade-off between transaction overhead and rollback cost, rather than guessing.

## Deep Dive

### The reader: from a line to an object

```java
record Product(String id, String name, BigDecimal price) {}

@Bean
FlatFileItemReader<Product> reader() {
  return new FlatFileItemReaderBuilder<Product>()
      .name("productReader")
      .resource(new FileSystemResource("products.csv"))
      .linesToSkip(1)
      .delimited()
      .names("id", "name", "price")
      .targetType(Product.class)
      .build();
}
```

The reader gives one item at a time. `targetType` creates the record with the fields of the line. Write a `FieldSetMapper` only when the conversion is not direct.

### The writer: receives the whole chunk

This one updates the product, and inserts it when it does not exist:

```java
class ProductJdbcItemWriter implements ItemWriter<Product> {

  private final JdbcTemplate jdbc;

  ProductJdbcItemWriter(JdbcTemplate jdbc) { this.jdbc = jdbc; }

  @Override
  public void write(Chunk<? extends Product> chunk) {
    for (Product p : chunk) {
      int updated = jdbc.update("update product set name = ?, price = ? where id = ?",
          p.name(), p.price(), p.id());
      if (updated == 0) {
        jdbc.update("insert into product (id, name, price) values (?, ?, ?)",
            p.id(), p.name(), p.price());
      }
    }
  }
}
```

Because it can repeat the same write without an error, a restart is safer. For a simple `insert`, use `JdbcBatchItemWriterBuilder`, which sends the commands in a batch.

### The chunk: one transaction for each group

```java
@Bean
Step readWrite(JobRepository jobRepository, PlatformTransactionManager transactionManager,
    ItemReader<Product> reader, ItemWriter<Product> writer) {
  return new StepBuilder("readWrite", jobRepository)
      .<Product, Product>chunk(100)
      .transactionManager(transactionManager)
      .reader(reader)
      .writer(writer)
      .build();
}
```

The step reads 100 items, writes the 100 together and commits. **Always pass the `transactionManager`:** without it, an error does not undo the writes of the chunk (measured in `spring-batch-fault-tolerant-step-configuration`).

```mermaid
flowchart LR
    R["ItemReader<br/>reads one item"] --> A{"chunk is full?"}
    A -->|no| R
    A -->|yes| W["ItemWriter.write(chunk)"]
    W --> C["commit"]
    C --> R
```

I tested 300 items, with an error on item 157:

| Run | Result | Rows in the database |
|---|---|---|
| first | `FAILED` | 100 |
| again, with the same parameters | `COMPLETED`, read only from 101 to 300 | 300 |
| again, with the same parameters | `JobInstanceAlreadyCompleteException` | 300 |

The second row is the main reason to use Spring Batch: the job continued from where it stopped.

### Which chunk size to use

I wrote 20,000 rows in an H2 database, on my machine:

| Chunk | Time | Commits |
|---|---|---|
| 1 | 381 ms | 20,000 |
| 10 | 57 ms | 2,000 |
| 100 | 29 ms | 200 |
| 1,000 | 27 ms | 20 |
| 10,000 | 28 ms | 2 |

Above 100, there was almost no gain, but each error undoes more work and the items use more memory. **Start with 100** and measure with your database. With a database on the network, the gain can continue for longer.

### `Tasklet`: a step that is not a loop

Unzipping a file does not read and write items. For this, use a `Tasklet`:

```java
@Bean
Step decompress(JobRepository jobRepository) {
  return new StepBuilder("decompress", jobRepository)
      .tasklet((contribution, context) -> {
        // unzip the file here
        return RepeatStatus.FINISHED;
      })
      .build();
}
```

It runs until it returns `FINISHED`. If it writes to the database, pass the `transactionManager` as the second argument of `tasklet`.

### The domain model: Job, Step, JobInstance, JobExecution, StepExecution

A `Job` is the logical definition of a batch process (its steps and their order); it holds no execution state itself. Running it produces:

- **`JobInstance`** — a logical run, identified by the job's name plus its identifying `JobParameters`. Importing today's file and tomorrow's file are two different `JobInstance`s of the same `Job`.
- **`JobExecution`** — one technical attempt at a `JobInstance`. If today's run fails and is restarted, it's the same `JobInstance` but a new `JobExecution` — status, start/end time, and exit status all belong here.
- **`StepExecution`** — one attempt at a single step within a `JobExecution`, tracking read/write/commit/rollback/skip counts for that step specifically.

The `JobRepository` records all of this in the database, and the `JobOperator` starts the job. See `spring-batch-job-model`.

```mermaid
classDiagram
    class Job { logical definition, holds no execution state }
    class JobInstance { job name + identifying JobParameters }
    class JobExecution { one attempt at a JobInstance }
    class StepExecution { one attempt at a Step, within a JobExecution }
    Job --> JobInstance : produces
    JobInstance "1" --> "*" JobExecution : attempts
    JobExecution "1" --> "*" StepExecution : per step
```

### Joining the steps in a job

```java
@Bean
Job importProducts(JobRepository jobRepository, Step decompress, Step readWrite) {
  return new JobBuilder("importProducts", jobRepository)
      .start(decompress)
      .next(readWrite)
      .build();
}
```

The 2012 book does the same in XML. That format has been deprecated since version 6.0. If you find it in an old project, `commit-interval` is the chunk size.

## Trade-offs

- **A bigger chunk is not always faster.** See the table: from 100 on, only the risk grows.
- **By default, a `Tasklet` starts from zero after an error.** It does not know where it stopped. For many items, prefer a chunk.
- **The same parameters mean the same execution.** A daily job needs the date as a parameter. Without it, the second day gives an error, because the job has already finished.

## Documentation Links

- [Spring Batch in Action (Manning, 2012) — Chapter 1: "Introducing Spring Batch", p. 16-27](https://www.manning.com/books/spring-batch-in-action) — doc
- [Spring Batch Reference — Domain Language (Job, Step, JobInstance, JobExecution, StepExecution, JobRepository)](https://docs.spring.io/spring-batch/reference/domain.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
