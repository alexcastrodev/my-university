---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

To partition is to divide the data into parts, such as "from 1 to 1,000" and "from 1,001 to 2,000", and process them at the same time. Each part is a complete step, with its own position. For this reason, it is the safest way to accelerate reading **and** writing. This lesson shows the complete code and what happens when the parts are unequal.

## Use Cases

- Process a table of millions of rows more quickly.
- Read several files at the same time.
- Repeat, after an error, only the part that failed.

## Deep Dive

I tested everything with Spring Batch 6.1 and PostgreSQL 17.

### 1. Divide

```java
@Bean
Partitioner byId(JdbcTemplate jdbc) {
  return gridSize -> {
    long min = jdbc.queryForObject("select coalesce(min(id), 0) from product", Long.class);
    long max = jdbc.queryForObject("select coalesce(max(id), 0) from product", Long.class);
    long size = (max - min) / gridSize + 1;
    Map<String, ExecutionContext> partitions = new HashMap<>();
    for (int i = 0; i < gridSize; i++) {
      var context = new ExecutionContext();
      context.putLong("from", min + i * size);
      context.putLong("to", min + (i + 1) * size - 1);
      partitions.put("part" + i, context);
    }
    return partitions;
  };
}
```

A `Partitioner` returns a map: the name of each part and its limits. It does not read the data.

### 2. Read only one part

```java
@Bean
@StepScope
JdbcPagingItemReader<Long> partReader(DataSource dataSource,
    @Value("#{stepExecutionContext['from']}") long from,
    @Value("#{stepExecutionContext['to']}") long to) throws Exception {
  return new JdbcPagingItemReaderBuilder<Long>()
      .name("partReader")
      .dataSource(dataSource)
      .selectClause("id")
      .fromClause("product")
      .whereClause("id between :from and :to")
      .parameterValues(Map.of("from", from, "to", to))
      .sortKeys(Map.of("id", Order.ASCENDING))
      .rowMapper((rs, row) -> rs.getLong(1))
      .pageSize(500)
      .build();
}
```

`@StepScope` creates one reader for each part, with its own `from` and `to`.

### 3. Put it together

```java
var executor = new SimpleAsyncTaskExecutor("part-");
executor.setVirtualThreads(true);
executor.setConcurrencyLimit(8);

Step manager = new StepBuilder("manager", jobRepository)
    .partitioner("worker", byId)
    .step(worker)
    .gridSize(8)
    .taskExecutor(executor)
    .build();
```

`worker` is an ordinary step, with this reader and its writer.

### How much faster it is

20,000 rows, in chunks of 100, with a writer that takes at least 20 ms per chunk:

| Parts | Time |
|---|---|
| 1 | 6.2 s |
| 4 | 1.4 s |
| 8 | 0.8 s |
| 40, without a thread limit | 0.7 s |

From 8 to 40 there was almost no gain: the pool had 10 connections. **The number of connections decides, not the number of threads.**

### The restart repeats only what failed

I made one of the 4 parts fail:

| | Parts that ran | Rows processed |
|---|---|---|
| first execution | 4, and one failed | 15,000 |
| restart | **only the one that failed** | 5,000 |

At the end, the 20,000 rows were complete.

### Unequal parts

The division above supposes that the numbers are well distributed. I added 100 rows with an `id` above 1 million, and used 4 parts:

| Part | Rows |
|---|---|
| 0 | **20,000** |
| 1 and 2 | 0 |
| 3 | 100 |

The time returned to 6.2 seconds, as if there were no partition. When the numbers have gaps, divide by the quantity of rows:

```sql
select n, min(id) as "from", max(id) as "to"
from (select id, ntile(8) over (order by id) as n from product) t
group by n;
```

This query reads the entire index, but only once.

### Several files

Use `MultiResourcePartitioner`: each file becomes a part. The reader receives the path in `#{stepExecutionContext['fileName']}`.

### On several servers

The same `Partitioner` works with workers on other machines, with `spring-batch-integration`. Only the limits travel, not the data. Start on one server: in most cases, the database reaches its limit first.

## Trade-offs

- **The parts must not touch the same rows.** If they do, one waits for the lock of the other, or there is a deadlock.
- **Use more parts than threads when the work varies.** With 32 parts and 8 threads, a slow part does not hold the others.
- **The data can change during the job.** A row created after the division, above the maximum `id`, is left for the next execution.
- **Each part is a row in the history.** Thousands of parts make the tables of Spring Batch grow.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 13, "Scaling and parallel processing", sections 13.5-13.6, "Fine-grained scaling with partitioning" / "Comparing patterns", p. 394-405 — doc
- [Spring Batch Reference — Scaling and Parallel Processing (Partitioning, PartitionHandler, Partitioner, gridSize, binding input data to steps)](https://docs.spring.io/spring-batch/reference/scalability.html) — doc
- [Spring Batch Reference — Externalizing Batch Process Execution (Remote Partitioning, @EnableBatchIntegration builder factories)](https://docs.spring.io/spring-batch/reference/spring-batch-integration/externalizing-execution.html) — doc
- [Spring Batch 6.0 Migration Guide (partition package relocations, JobExplorer to JobRepository, XML namespace deprecation)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Batch API — PartitionHandler (org.springframework.batch.core.partition)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/partition/PartitionHandler.html) — doc
- [Spring Batch API — StepExecutionSplitter (split(StepExecution, int gridSize))](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/partition/StepExecutionSplitter.html) — doc
- [Spring Batch API — org.springframework.batch.core.partition.support (TaskExecutorPartitionHandler, SimplePartitioner, SimpleStepExecutionSplitter)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/partition/support/package-summary.html) — doc
- [Spring Batch API — MultiResourcePartitioner (keyName defaults to "fileName")](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/partition/support/MultiResourcePartitioner.html) — doc
- [Spring Batch API — PartitionStepBuilder (partitioner, step, gridSize, taskExecutor, partitionHandler, splitter, aggregator)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/builder/PartitionStepBuilder.html) — doc
- [Spring Batch API — StepExecutionRequestHandler (setJobRepository, setStepLocator)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/integration/partition/StepExecutionRequestHandler.html) — doc
