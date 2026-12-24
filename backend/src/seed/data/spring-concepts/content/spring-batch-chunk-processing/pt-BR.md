---
version: 1.1
updatedAt: 2026-12-24
title: Processamento Orientado a Chunks no Spring Batch
summary: Como o Spring Batch lê itens um a um e os grava em chunks, uma transação para cada, como um job continua de onde parou e que tamanho de chunk usar, com medições.
---
## Objective

Entenda o modelo de processamento orientado a chunks do Spring Batch — um `ItemReader` alimenta itens em chunks transacionais de tamanho fixo que um `ItemWriter` confirma (commit) juntos — e o modelo de domínio que acompanha uma execução em lote (`Job`, `Step`, `JobInstance`, `JobExecution`, `StepExecution`, `JobRepository`), além de como um job é montado hoje com `JobBuilder`/`StepBuilder` em vez do namespace XML de batch, agora deprecated.

## Use Cases

- Importar um arquivo texto grande para um banco de dados em chunks transacionais de tamanho fixo, em vez de uma única transação gigante para o arquivo inteiro ou um commit por linha.
- Rodar uma unidade de trabalho que não é de leitura/escrita — descompactar um arquivo, limpar um diretório — como um step que não se encaixa no formato reader/processor/writer, via um `Tasklet`.
- Distinguir "a importação de hoje já rodou" de "quantas vezes tentamos rodá-la": a identidade de um `JobInstance` vem do nome do job mais seus `JobParameters` identificadores, enquanto cada tentativa (incluindo retentativas após uma falha) ganha seu próprio `JobExecution`.
- Decidir o intervalo de commit (tamanho do chunk) de um step com base no trade-off entre overhead de transação e custo de rollback, em vez de chutar.

## Deep Dive

### O reader: de uma linha para um objeto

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

O reader entrega um item por vez. O `targetType` cria o record com os campos da linha. Escreva um `FieldSetMapper` só quando a conversão não for direta.

### O writer: recebe o chunk inteiro

Este atualiza o produto e o insere quando ele não existe:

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

Como ele pode repetir a mesma escrita sem erro, um reinício fica mais seguro. Para um `insert` simples, use o `JdbcBatchItemWriterBuilder`, que envia os comandos em lote.

### O chunk: uma transação para cada grupo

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

O step lê 100 itens, grava os 100 juntos e faz o commit. **Passe sempre o `transactionManager`:** sem ele, um erro não desfaz as escritas do chunk (medido em `spring-batch-fault-tolerant-step-configuration`).

```mermaid
flowchart LR
    R["ItemReader<br/>lê um item"] --> A{"chunk cheio?"}
    A -->|não| R
    A -->|sim| W["ItemWriter.write(chunk)"]
    W --> C["commit"]
    C --> R
```

Testei 300 itens, com um erro no item 157:

| Execução | Resultado | Linhas no banco |
|---|---|---|
| primeira | `FAILED` | 100 |
| de novo, com os mesmos parâmetros | `COMPLETED`, leu só do 101 ao 300 | 300 |
| de novo, com os mesmos parâmetros | `JobInstanceAlreadyCompleteException` | 300 |

A segunda linha é o principal motivo para usar o Spring Batch: o job continuou de onde parou.

### Que tamanho de chunk usar

Gravei 20.000 linhas em um banco H2, na minha máquina:

| Chunk | Tempo | Commits |
|---|---|---|
| 1 | 381 ms | 20.000 |
| 10 | 57 ms | 2.000 |
| 100 | 29 ms | 200 |
| 1.000 | 27 ms | 20 |
| 10.000 | 28 ms | 2 |

Acima de 100, quase não houve ganho, mas cada erro desfaz mais trabalho e os itens usam mais memória. **Comece com 100** e meça com o seu banco. Com um banco na rede, o ganho pode continuar por mais tempo.

### `Tasklet`: um step que não é um loop

Descompactar um arquivo não lê e grava itens. Para isso, use um `Tasklet`:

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

Ele roda até devolver `FINISHED`. Se ele grava no banco, passe o `transactionManager` como segundo argumento de `tasklet`.

### O modelo de domínio: Job, Step, JobInstance, JobExecution, StepExecution

Um `Job` é a definição lógica de um processo em lote (seus steps e a ordem entre eles); ele próprio não guarda estado de execução. Executá-lo produz:

- **`JobInstance`** — uma execução lógica, identificada pelo nome do job mais seus `JobParameters` identificadores. Importar o arquivo de hoje e o de amanhã são dois `JobInstance`s diferentes do mesmo `Job`.
- **`JobExecution`** — uma tentativa técnica de um `JobInstance`. Se a execução de hoje falhar e for reiniciada, é o mesmo `JobInstance`, mas um novo `JobExecution` — status, horário de início/fim e exit status pertencem todos aqui.
- **`StepExecution`** — uma tentativa de um único step dentro de um `JobExecution`, rastreando contagens de leitura/escrita/commit/rollback/skip especificamente para aquele step.

O `JobRepository` registra tudo isso no banco, e o `JobOperator` inicia o job. Veja `spring-batch-job-model`.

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

### Juntando os steps em um job

```java
@Bean
Job importProducts(JobRepository jobRepository, Step decompress, Step readWrite) {
  return new JobBuilder("importProducts", jobRepository)
      .start(decompress)
      .next(readWrite)
      .build();
}
```

O livro de 2012 faz o mesmo em XML. Esse formato está depreciado desde a versão 6.0. Se você o encontrar em um projeto antigo, o `commit-interval` é o tamanho do chunk.

## Trade-offs

- **Um chunk maior nem sempre é mais rápido.** Veja a tabela: a partir de 100, só o risco cresce.
- **Por padrão, um `Tasklet` recomeça do zero depois de um erro.** Ele não sabe onde parou. Para muitos itens, prefira um chunk.
- **Os mesmos parâmetros significam a mesma execução.** Um job diário precisa da data como parâmetro. Sem ela, o segundo dia dá erro, porque o job já terminou.

## Documentation Links

- [Spring Batch in Action (Manning, 2012) — Chapter 1: "Introducing Spring Batch", p. 16-27](https://www.manning.com/books/spring-batch-in-action) — doc
- [Spring Batch Reference — Domain Language (Job, Step, JobInstance, JobExecution, StepExecution, JobRepository)](https://docs.spring.io/spring-batch/reference/domain.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
