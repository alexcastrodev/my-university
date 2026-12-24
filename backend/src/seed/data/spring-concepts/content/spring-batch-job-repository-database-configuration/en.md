---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The `JobRepository` keeps the history of the jobs in the database. This lesson shows how to configure it, and what happens when two servers start the same job at the same moment. Its protection has a gap, and the lesson shows how to close it.

## Use Cases

- Run a job in an application that has more than one server.
- Keep the Spring Batch tables together with others, without a name conflict.
- Discover why the error message in the history is cut.

## Deep Dive

I tested everything with Spring Batch 6.1, Spring Boot 4.2 and PostgreSQL 17.

### Configuration in Spring Boot

With `spring-boot-starter-batch-jdbc`, the repository is ready. You change it with properties:

```yaml
spring:
  batch:
    jdbc:
      initialize-schema: never
      table-prefix: BATCH_
      isolation-level-for-create: serializable
```

- **`initialize-schema`:** with `never`, you create the tables in your migrations.
- **`table-prefix`:** changes the start of the table names. **Spring Boot does not create the tables with the new name.** With `APP_`, my application failed with `relation "app_job_instance" does not exist`. Copy the script and change the names in it.
- **`isolation-level-for-create`:** see the next section.

Without Spring Boot, or with a database only for the history, use the annotations:

```java
@Configuration
@EnableBatchProcessing
@EnableJdbcJobRepository(
    dataSourceRef = "batchDataSource",
    transactionManagerRef = "batchTransactionManager")
class BatchConfig {}
```

### Two servers start the same job

A schedule in an application with several servers starts the same job in all of them. I tested 4 starts at the same moment, with the same parameters:

| Situation | How many times the job ran |
|---|---|
| first time (20 rounds) | 1, in all the rounds |
| restart after a failure (30 rounds) | **more than 1, in all the rounds** |

**The first time is protected.** The table does not accept two equal instances, and the others receive an error. With PostgreSQL and the default isolation (`SERIALIZABLE`), it was `CannotAcquireLockException`. With `READ_COMMITTED`, it was `DuplicateKeyException`.

**The restart is not.** The instance already exists, and each server creates a new execution before it sees the others. The three isolation levels that I tested gave the same result, including `SERIALIZABLE`.

### Closing the gap with a lock

Let only one server start the job. In PostgreSQL, a lock from the database is enough:

```java
void startOnce(Job job, JobParameters parameters) throws Exception {
  try (Connection c = dataSource.getConnection()) {
    c.setAutoCommit(false);
    try (PreparedStatement st = c.prepareStatement(
        "select pg_try_advisory_xact_lock(hashtext(?))")) {
      st.setString(1, job.getName());
      ResultSet rs = st.executeQuery();
      rs.next();
      if (rs.getBoolean(1)) {              // false: another server is running it
        jobOperator.start(job, parameters);
      }
    } finally {
      c.rollback();                        // releases the lock
    }
  }
}
```

With this code, in 30 rounds the job never ran twice. If the server stops, the connection closes and the lock is released. The code holds one connection during the entire job, so count it in the size of the pool.

In other databases, a library such as ShedLock does the same with a table.

### Limits of the tables

The error message has at most **2,500** characters. An error of 5,000 characters was cut in the history. For the complete message, look at the log.

## Trade-offs

- **Do not lower the isolation level without a reason.** The default is safe, and is used only for a moment, when the execution is created.
- **A separate database for the history isolates the load,** but the history and the data are no longer saved in the same transaction.
- **`JobExplorer` and `JobRepositoryFactoryBean` are deprecated.** `JobRepository` already does the queries, and `JdbcJobRepositoryFactoryBean` replaces the second.
- **The 2012 book uses `MapJobRepositoryFactoryBean`** for the repository in memory. It no longer exists. The current one is `ResourcelessJobRepository`, which does not allow restarting from the step that failed.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", section 3.3, "Configuring the job repository", p. 72-75 — doc
- [Spring Batch Reference — Configuring a JobRepository (@EnableJdbcJobRepository, JdbcJobRepositoryFactoryBean)](https://docs.spring.io/spring-batch/reference/job/configuring-repository.html) — doc
- [Spring Batch Reference — What's New in Spring Batch 6 (JobRepository now extends JobExplorer)](https://docs.spring.io/spring-batch/reference/whatsnew.html) — doc
- [Spring Batch API — Deprecated List (lobHandler / setLobHandler removal)](https://docs.spring.io/spring-batch/docs/current/api/deprecated-list.html) — doc
