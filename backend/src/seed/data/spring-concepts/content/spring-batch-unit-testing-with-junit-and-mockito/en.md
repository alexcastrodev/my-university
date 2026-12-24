---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A job runs at night, and nobody sees the screen. If it writes a wrong price, the error may only appear weeks later. The rules of a job are in small classes, which can be tested in milliseconds, without Spring and without a database. This lesson shows what to test in this way, and what a test with mocks **does not** prove.

## Use Cases

- Test the rule that accepts, changes or ignores an item.
- Check if a CSV with quotes and commas is read correctly.
- Test the code that a step returns.

## Deep Dive

I ran all the tests with Spring Batch 6.1, JUnit and AssertJ. The five tests took 0.03 second.

### The processor: an ordinary class

```java
class PriceProcessor implements ItemProcessor<Product, Product> {
  @Override
  public Product process(Product product) {
    if (product.name().isBlank()) {
      return null;
    }
    if (product.price().signum() < 0) {
      throw new IllegalArgumentException("negative price: " + product.id());
    }
    return new Product(product.id(), product.name().strip(), product.price());
  }
}
```

```java
class PriceProcessorTest {
  PriceProcessor processor = new PriceProcessor();

  @Test
  void removesSpacesFromTheName() {
    var result = processor.process(new Product(1, " Pen ", BigDecimal.ONE));
    assertThat(result.name()).isEqualTo("Pen");
  }

  @Test
  void ignoresProductWithoutName() {
    assertThat(processor.process(new Product(1, " ", BigDecimal.ONE))).isNull();
  }

  @Test
  void refusesNegativePrice() {
    assertThatIllegalArgumentException()
        .isThrownBy(() -> processor.process(new Product(7, "Pen", new BigDecimal("-1"))))
        .withMessageContaining("7");
  }
}
```

There is nothing from Spring Batch in the test. Remember that `null` means "ignore this item".

### The reader: with text in memory

Create the reader in a method that receives the file. The job and the test use the same method:

```java
static List<Product> readAll(String csv) throws Exception {
  var reader = Products.reader(new ByteArrayResource(csv.getBytes()));
  reader.open(new ExecutionContext());
  try {
    var products = new ArrayList<Product>();
    for (Product product; (product = reader.read()) != null; ) {
      products.add(product);
    }
    return products;
  } finally {
    reader.close();
  }
}

@Test
void readsNameWithComma() throws Exception {
  assertThat(readAll("id,name,price\n1,\"Pen, blue\",2.50\n"))
      .containsExactly(new Product(1, "Pen, blue", new BigDecimal("2.50")));
}
```

It is worth testing the strange lines of your real file: accents, quotes, an empty field and a missing column. A short line gives a clear error:

```text
FlatFileParseException: Parsing error at line: 2 ... input=[1,Pen]
Incorrect number of tokens found in record: expected 3 actual 2
```

`open` is mandatory. Without it, the result is `ReaderNotOpenException`.

### The tasklet: with `MetaDataInstanceFactory`

`spring-batch-test` creates the objects that Spring Batch would pass:

```java
@Test
void informsThatThereIsNoFile() throws Exception {
  var contribution = MetaDataInstanceFactory.createStepExecution().createStepContribution();

  new CheckInput(Path.of("no-file.csv")).execute(contribution, null);

  assertThat(contribution.getExitStatus().getExitCode()).isEqualTo("NO INPUT");
}
```

It also accepts parameters: `createStepExecution(jobParameters)`.

### What a mock does not prove

I tested a writer with this SQL, which has **two errors**, the name of the table and of a column:

```sql
insert into prodct (id, nme) values (?, ?, ?)
```

With `mock(JdbcTemplate.class)`, the test **passed**. The mock accepts any text. The same happens with a mocked `RestClient`, a mocked repository and any other external system.

| What you test | How |
|---|---|
| a rule | unit test, without mocks |
| reading a file | unit test, with text in memory |
| SQL | real database (`spring-batch-integration-and-functional-testing`) |
| restart, skip, transaction | complete job, with a real database |
| "the e-mail is sent when it fails" | here a mock is useful |

A mock is good to answer "was it called?", when the call itself is the rule.

## Trade-offs

- **Separate the rule from the framework.** If the processor is difficult to test, the rule probably belongs in another class.
- **Do not test Spring Batch.** You do not need to verify that it calls the writer after the processor.
- **Unit tests do not see the wiring.** A reader without `@StepScope` or a wrong name passes in all of them. Have at least one test of the complete job.
- **Prefer the result to the call.** `assertThat(result)` survives a change in the code better than `verify(...)`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 14, "Testing batch applications", sections 14.1-14.2, "The what and why of testing" / "Unit testing", p. 408-425 — doc
- [Spring Batch Reference — Unit Testing (`MetaDataInstanceFactory`, mocking domain objects, JUnit 4 unsupported as of 6.0)](https://docs.spring.io/spring-batch/reference/testing.html) — doc
- [Spring Batch 6.0.4 API — `org.springframework.batch.test.MetaDataInstanceFactory`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/test/MetaDataInstanceFactory.html) — doc
- [Spring Batch 6.0.4 API — `org.springframework.batch.infrastructure.item.Chunk`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/Chunk.html) — doc
- [Spring Batch 6.0.4 API — `org.springframework.batch.core.step.tasklet.Tasklet`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/tasklet/Tasklet.html) — doc
- [Spring Batch 6.0.4 API — `org.springframework.batch.core.job.parameters.JobParametersValidator`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/job/parameters/JobParametersValidator.html) — doc
- [Spring Batch 6.0 Migration Guide — core package relocations and JUnit 4 removal](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [JUnit 6 User Guide — Jupiter annotations, assertions, `assertThrows`](https://docs.junit.org/current/user-guide/) — doc
- [Mockito framework site — current `mockito-core` and core API](https://site.mockito.org/) — doc
- [Mockito 5 release notes — Java 11 baseline, inline mock maker, minimal API change](https://github.com/mockito/mockito/wiki/Draft-Mockito-5-release-notes) — doc
