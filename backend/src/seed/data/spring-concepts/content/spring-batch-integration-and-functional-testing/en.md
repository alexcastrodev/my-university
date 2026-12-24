---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The most important questions about a job can only be answered by running it: is the SQL correct, does it continue after an error, does it write the same row twice? This lesson shows a test that starts the complete job, with a real PostgreSQL, and the five problems that almost everyone meets when writing the first one.

## Use Cases

- Prove that the import writes the correct rows.
- Prove that the restart does not duplicate anything.
- Check a new version of Spring Batch before updating production.

## Deep Dive

I ran everything with Spring Boot 4.2, Spring Batch 6.1 and PostgreSQL 17 in Testcontainers. Five tests of the complete job took 5.5 seconds in total, with the start of the database.

### The complete test

```java
@SpringBatchTest
@SpringBootTest(properties = "spring.batch.job.enabled=false")
@Testcontainers
class ImportProductsTest {
  @Container
  @ServiceConnection
  static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17");

  @Autowired JobOperatorTestUtils job;
  @Autowired JobRepositoryTestUtils history;
  @Autowired JdbcTemplate jdbc;
  @TempDir Path dir;

  @BeforeEach
  void clean() {
    history.removeJobExecutions();
    jdbc.update("delete from product");
  }

  @Test
  void importsAndIgnoresProductWithoutName() throws Exception {
    var execution = job.startJob(input("id,name,price\n1,Pen,2\n2, ,3\n3,Cup,4\n"));

    assertThat(execution.getStatus()).isEqualTo(BatchStatus.COMPLETED);
    assertThat(rows()).isEqualTo(2);
  }

  JobParameters input(String csv) throws Exception {
    Path file = Files.writeString(dir.resolve("products.csv"), csv);
    return new JobParametersBuilder().addString("input", "file:" + file).toJobParameters();
  }

  int rows() {
    return jdbc.queryForObject("select count(*) from product", Integer.class);
  }
}
```

- `@SpringBatchTest` supplies `JobOperatorTestUtils`, which starts the job, and `JobRepositoryTestUtils`, which clears the history.
- `@ServiceConnection` connects the application to the database of the container.

The dependencies:

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-batch-jdbc-test</artifactId>
  <scope>test</scope>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-testcontainers</artifactId>
  <scope>test</scope>
</dependency>
<dependency>
  <groupId>org.testcontainers</groupId>
  <artifactId>testcontainers-postgresql</artifactId>
  <scope>test</scope>
</dependency>
<dependency>
  <groupId>org.testcontainers</groupId>
  <artifactId>testcontainers-junit-jupiter</artifactId>
  <scope>test</scope>
</dependency>
```

### The test that is worth the most: the restart

```java
@Test
void continuesAfterAnError() throws Exception {
  var parameters = input("id,name,price\n1,Pen,2\n2,Cup,3\n3,Bag,-1\n4,Box,5\n");
  assertThat(job.startJob(parameters).getStatus()).isEqualTo(BatchStatus.FAILED);
  assertThat(rows()).isEqualTo(2);

  input("id,name,price\n1,Pen,2\n2,Cup,3\n3,Bag,1\n4,Box,5\n");
  assertThat(job.startJob(parameters).getStatus()).isEqualTo(BatchStatus.COMPLETED);
  assertThat(rows()).isEqualTo(4);
}
```

The first execution writes 2 rows and stops at the negative price. The file is corrected, and the second continues from where it stopped. This test finds a reader without a name, a wrong transaction and a writer that duplicates, all at once.

### Only one step

```java
var execution = job.startStep("load", parameters, new ExecutionContext());
```

Useful in a job with many steps. The last argument is the context of the job, in case the step needs a value from a previous one.

### Five common problems

**1. The job runs alone when the test starts.** Without `spring.batch.job.enabled=false`, Spring Boot starts the job together with the context. In my test, there was already a `FAILED` execution in the history before the first line.

**2. `@Transactional` in the test.** It does not work:

```text
IllegalStateException: Existing transaction detected in JobRepository.
```

Spring Batch needs to do its own commits. Clear the tables in `@BeforeEach`, as above.

**3. The second test says that the job has already finished.** The same parameters identify the same execution, and the result is `JobInstanceAlreadyCompleteException`. `removeJobExecutions()` solves it.

**4. The application has two jobs.** The message is `Job must not be null`. Choose one with `job.setJob(importProducts)`.

**5. H2 in the place of the real database.** An `insert ... on conflict (id) do update`, which PostgreSQL accepts, failed in H2 with `BadSqlGrammarException`, even with `MODE=PostgreSQL`. The opposite is worse: something passes in H2 and fails in production.

### Test a `@StepScope` reader alone

It is rarely necessary, because the test of the job already covers it. If you need it, declare in the test a method that returns a `StepExecution` with the parameters:

```java
StepExecution getStepExecution() {
  return MetaDataInstanceFactory.createStepExecution(parameters);
}
```

`@SpringBatchTest` finds it by the return type.

## Trade-offs

- **Few tests of the job, many of the rules.** One of success, one of restart and one for each special configuration, such as skip, are enough. The rest goes to unit tests.
- **Use small files.** Five lines with the chunk size set to 2 already show the errors of a restart.
- **Volume is another test.** Time and memory with a million rows are measured separately, before production.
- **Old examples use `JobLauncherTestUtils`.** It is deprecated since version 6.0. `JobOperatorTestUtils` replaces it.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 14, "Testing batch applications", sections 14.3-14.5, "Integration testing" / "Functional testing" / "Summary", p. 425-437 — doc
- [Spring Batch Reference — Unit Testing (`@SpringBatchTest`, `JobOperatorTestUtils`, `StepScopeTestExecutionListener`, `MetaDataInstanceFactory`)](https://docs.spring.io/spring-batch/reference/testing.html) — doc
- [Spring Batch API — `@SpringBatchTest` (`org.springframework.batch.test.context`, since 4.1)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/test/context/SpringBatchTest.html) — doc
- [Spring Batch API — `JobOperatorTestUtils` (since 6.0: `startJob`, `startStep`)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/test/JobOperatorTestUtils.html) — doc
- [Spring Batch API — `JobLauncherTestUtils` (deprecated since 6.0, removal in 6.2 or later)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/test/JobLauncherTestUtils.html) — doc
- [Spring Batch API — `StepScopeTestExecutionListener` (`getStepExecution` factory method)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/test/StepScopeTestExecutionListener.html) — doc
- [Spring Batch 6.0 Migration Guide — JUnit 4 deprecation, `spring-batch-infrastructure` package relocation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Batch issue #4181 — Deprecate `AssertFile` (use JUnit 5 `assertLinesMatch` / AssertJ)](https://github.com/spring-projects/spring-batch/issues/4181) — doc
- [Spring Framework Reference — Executing SQL scripts in tests (`@Sql`)](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/executing-sql.html) — doc
- [Spring Framework Reference — Embedded database support (`EmbeddedDatabaseBuilder`)](https://docs.spring.io/spring-framework/reference/data-access/jdbc/embedded-database-support.html) — doc
- [Spring Framework Reference — TestContext support classes (`@SpringJUnitConfig`, `SpringExtension`)](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/support-classes.html) — doc
