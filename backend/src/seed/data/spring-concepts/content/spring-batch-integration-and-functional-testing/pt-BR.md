---
version: 1.1
updatedAt: 2026-12-24
title: Testes de Integração e Funcionais de Jobs Spring Batch
summary: Como testar um job completo do Spring Batch com um PostgreSQL real, incluindo o reinício depois de um erro, e os cinco problemas que aparecem no primeiro teste.
---
## Objective

As perguntas mais importantes sobre um job só podem ser respondidas rodando o job: o SQL está certo, ele continua depois de um erro, ele grava a mesma linha duas vezes? Esta lição mostra um teste que inicia o job completo, com um PostgreSQL real, e os cinco problemas que quase todo mundo encontra ao escrever o primeiro.

## Use Cases

- Provar que a importação grava as linhas corretas.
- Provar que o reinício não duplica nada.
- Conferir uma versão nova do Spring Batch antes de atualizar a produção.

## Deep Dive

Rodei tudo com Spring Boot 4.2, Spring Batch 6.1 e PostgreSQL 17 no Testcontainers. Cinco testes do job completo levaram 5,5 segundos no total, com o início do banco.

### O teste completo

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

- O `@SpringBatchTest` fornece o `JobOperatorTestUtils`, que inicia o job, e o `JobRepositoryTestUtils`, que limpa o histórico.
- O `@ServiceConnection` conecta a aplicação ao banco do container.

As dependências:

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

### O teste que mais vale a pena: o reinício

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

A primeira execução grava 2 linhas e para no preço negativo. O arquivo é corrigido, e a segunda continua de onde parou. Esse teste encontra um reader sem nome, uma transação errada e um writer que duplica, tudo de uma vez.

### Só um step

```java
var execution = job.startStep("load", parameters, new ExecutionContext());
```

Útil em um job com muitos steps. O último argumento é o contexto do job, caso o step precise de um valor de um anterior.

### Cinco problemas comuns

**1. O job roda sozinho quando o teste começa.** Sem `spring.batch.job.enabled=false`, o Spring Boot inicia o job junto com o contexto. No meu teste, já havia uma execução `FAILED` no histórico antes da primeira linha.

**2. `@Transactional` no teste.** Não funciona:

```text
IllegalStateException: Existing transaction detected in JobRepository.
```

O Spring Batch precisa fazer os seus próprios commits. Limpe as tabelas no `@BeforeEach`, como acima.

**3. O segundo teste diz que o job já terminou.** Os mesmos parâmetros identificam a mesma execução, e o resultado é `JobInstanceAlreadyCompleteException`. O `removeJobExecutions()` resolve.

**4. A aplicação tem dois jobs.** A mensagem é `Job must not be null`. Escolha um com `job.setJob(importProducts)`.

**5. H2 no lugar do banco real.** Um `insert ... on conflict (id) do update`, que o PostgreSQL aceita, falhou no H2 com `BadSqlGrammarException`, mesmo com `MODE=PostgreSQL`. O contrário é pior: algo passa no H2 e falha em produção.

### Testar sozinho um reader com `@StepScope`

Raramente é necessário, porque o teste do job já o cobre. Se você precisar, declare no teste um método que devolve um `StepExecution` com os parâmetros:

```java
StepExecution getStepExecution() {
  return MetaDataInstanceFactory.createStepExecution(parameters);
}
```

O `@SpringBatchTest` o encontra pelo tipo de retorno.

## Trade-offs

- **Poucos testes do job, muitos das regras.** Um de sucesso, um de reinício e um para cada configuração especial, como o skip, bastam. O resto vai para testes unitários.
- **Use arquivos pequenos.** Cinco linhas com o tamanho do chunk em 2 já mostram os erros de um reinício.
- **Volume é outro teste.** O tempo e a memória com um milhão de linhas são medidos à parte, antes da produção.
- **Exemplos antigos usam o `JobLauncherTestUtils`.** Ele está depreciado desde a versão 6.0. O `JobOperatorTestUtils` o substitui.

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
