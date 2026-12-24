---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

There are two ways to read a large table: with a cursor, which is one open query, or in pages, which are many small queries. Both work well when configured correctly. This lesson shows three configurations that go wrong. Two of them **skip rows, and the job still finishes as `COMPLETED`.**

## Use Cases

- Process millions of rows without filling the memory.
- Process the pending rows and mark each one as done.
- Choose between JDBC and JPA for a job.

## Deep Dive

I tested everything with Spring Batch 6.1 and PostgreSQL 17.

### Cursor: one open query

```java
@Bean
JdbcCursorItemReader<Product> productReader(DataSource dataSource) {
  return new JdbcCursorItemReaderBuilder<Product>()
      .name("productReader")
      .dataSource(dataSource)
      .sql("select id, name, price from product where status = 'NEW' order by id")
      .rowMapper(new DataClassRowMapper<>(Product.class))
      .fetchSize(1000)
      .build();
}
```

**Do not forget `fetchSize`.** I read 1 million rows with 160 MB of memory:

| Reader | Result |
|---|---|
| cursor, without `fetchSize` | `OutOfMemoryError`, with zero rows processed |
| cursor, with `fetchSize(1000)` | finished in 2.8 seconds |
| pages of 1,000 | finished in 2.9 seconds |

Without it, the PostgreSQL driver brings the entire result at once.

### Pages: many small queries

```java
@Bean
JdbcPagingItemReader<Product> productReader(DataSource dataSource) throws Exception {
  return new JdbcPagingItemReaderBuilder<Product>()
      .name("productReader")
      .dataSource(dataSource)
      .selectClause("id, name, price")
      .fromClause("product")
      .whereClause("status = 'NEW'")
      .sortKeys(Map.of("id", Order.ASCENDING))
      .rowMapper(new DataClassRowMapper<>(Product.class))
      .pageSize(1000)
      .build();
}
```

Each page continues from the last `id` read: `where id > ? order by id limit 1000`. No query stays open, and more than one thread can use the reader.

**The `sortKeys` column must be unique.** I ordered 1,000 rows by a column with only 3 different values, in pages of 100. The job read **300 rows** and finished as `COMPLETED`. The next page looks for values greater than the last one, and skips the rest of the equal ones. Use the primary key, or add it as a second key.

### JPA in pages skips half of the rows

A common job reads the rows with status `NEW` and changes them to `DONE`. I tested it with 1,000 rows:

| Reader | Rows processed |
|---|---|
| `JdbcPagingItemReader` | 1,000 |
| `JdbcCursorItemReader` | 1,000 |
| `JpaCursorItemReader` | 1,000 |
| `JpaPagingItemReader` | **500** |

`JpaPagingItemReader` uses `offset`: "skip 100 and bring 100". But the first 100 are no longer `NEW`, and left the result. The query then skips 100 rows that nobody has read.

If the job changes what the filter uses, choose any of the other three.

### Which one to choose

| Situation | Reader |
|---|---|
| one thread, simple query | `JdbcCursorItemReader` |
| several threads, or a very long step | `JdbcPagingItemReader` |
| you need the JPA entity | `JpaCursorItemReader` |

## Trade-offs

- **A cursor keeps one connection during the entire step.** Count it in the size of the pool. A query open for hours also makes it harder for PostgreSQL to clean old rows.
- **JDBC is simpler for a job.** With JPA, reading only the `id` and the necessary columns avoids loading relations.
- **Compare the totals at the end.** Count the rows with the filter before you start, and compare with the number read. This finds the two errors of this lesson.
- **The Hibernate readers no longer exist** in version 6. The replacement is `JpaCursorItemReader`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 5, "Reading data", sections 5.5-5.6, "Reading from relational databases" / "Using ORM item readers", p. 139-151 — doc
- [Spring Batch Reference — Database (Cursor-based and Paging `ItemReader` implementations)](https://docs.spring.io/spring-batch/reference/readers-and-writers/database.html) — doc
- [Spring Batch 6.0.4 API — `org.springframework.batch.infrastructure.item.database.JdbcCursorItemReader`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/database/JdbcCursorItemReader.html) — doc
- [Spring Batch 6.0 Migration Guide (Hibernate item readers removed; `infrastructure` package relocation)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
