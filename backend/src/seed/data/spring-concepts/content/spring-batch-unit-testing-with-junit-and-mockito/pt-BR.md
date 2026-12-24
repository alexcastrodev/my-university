---
version: 1.1
updatedAt: 2026-12-24
title: Testes Unitários de Componentes Batch com JUnit e Mockito
summary: Como testar o processor, o reader e o tasklet de um job em milissegundos, sem Spring nem banco, e por que um teste com mocks aprova um SQL errado.
---
## Objective

Um job roda à noite, e ninguém vê a tela. Se ele grava um preço errado, o erro pode aparecer só semanas depois. As regras de um job ficam em classes pequenas, que podem ser testadas em milissegundos, sem Spring e sem banco. Esta lição mostra o que testar assim e o que um teste com mocks **não** prova.

## Use Cases

- Testar a regra que aceita, muda ou ignora um item.
- Conferir se um CSV com aspas e vírgulas é lido corretamente.
- Testar o código que um step devolve.

## Deep Dive

Rodei todos os testes com Spring Batch 6.1, JUnit e AssertJ. Os cinco testes levaram 0,03 segundo.

### O processor: uma classe comum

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

Não há nada do Spring Batch no teste. Lembre-se de que `null` significa "ignore este item".

### O reader: com texto na memória

Crie o reader em um método que recebe o arquivo. O job e o teste usam o mesmo método:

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

Vale a pena testar as linhas estranhas do seu arquivo real: acentos, aspas, um campo vazio e uma coluna que falta. Uma linha curta dá um erro claro:

```text
FlatFileParseException: Parsing error at line: 2 ... input=[1,Pen]
Incorrect number of tokens found in record: expected 3 actual 2
```

O `open` é obrigatório. Sem ele, o resultado é `ReaderNotOpenException`.

### O tasklet: com `MetaDataInstanceFactory`

O `spring-batch-test` cria os objetos que o Spring Batch passaria:

```java
@Test
void informsThatThereIsNoFile() throws Exception {
  var contribution = MetaDataInstanceFactory.createStepExecution().createStepContribution();

  new CheckInput(Path.of("no-file.csv")).execute(contribution, null);

  assertThat(contribution.getExitStatus().getExitCode()).isEqualTo("NO INPUT");
}
```

Ele também aceita parâmetros: `createStepExecution(jobParameters)`.

### O que um mock não prova

Testei um writer com este SQL, que tem **dois erros**, o nome da tabela e o de uma coluna:

```sql
insert into prodct (id, nme) values (?, ?, ?)
```

Com `mock(JdbcTemplate.class)`, o teste **passou**. O mock aceita qualquer texto. O mesmo acontece com um `RestClient` com mock, um repositório com mock e qualquer outro sistema externo.

| O que você testa | Como |
|---|---|
| uma regra | teste unitário, sem mocks |
| a leitura de um arquivo | teste unitário, com texto na memória |
| SQL | banco real (`spring-batch-integration-and-functional-testing`) |
| reinício, skip, transação | job completo, com um banco real |
| "o e-mail é enviado quando falha" | aqui um mock é útil |

Um mock é bom para responder "foi chamado?", quando a chamada em si é a regra.

## Trade-offs

- **Separe a regra do framework.** Se o processor é difícil de testar, a regra provavelmente pertence a outra classe.
- **Não teste o Spring Batch.** Você não precisa verificar que ele chama o writer depois do processor.
- **Testes unitários não veem a montagem.** Um reader sem `@StepScope` ou um nome errado passa em todos eles. Tenha pelo menos um teste do job completo.
- **Prefira o resultado à chamada.** O `assertThat(result)` resiste melhor a uma mudança no código do que o `verify(...)`.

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
