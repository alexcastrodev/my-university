---
version: 1.1
updatedAt: 2026-12-24
title: Step Scope e Late Binding com SpEL no Spring Batch
summary: Como o @StepScope cria um reader ou tasklet só quando o step começa, como ele recebe parâmetros do job e valores de steps anteriores e por que o método deve devolver a classe concreta.
---
## Objective

Um bean comum é criado quando a aplicação inicia. Mas o nome do arquivo a importar só é conhecido quando o job começa. O `@StepScope` cria o bean no início do step, quando os parâmetros já existem.

## Use Cases

- Ler um arquivo cujo nome chega como parâmetro do job.
- Passar um valor de um step para o seguinte.
- Usar o mesmo step para datas ou regiões diferentes.

## Deep Dive

Testei tudo com Spring Batch 6.1 e Spring Boot 4.2.

### Recebendo um parâmetro

```java
@Bean
@StepScope
FlatFileItemReader<String> fileReader(@Value("#{jobParameters['input.file']}") String file) {
  return new FlatFileItemReaderBuilder<String>()
      .name("fileReader")
      .resource(new FileSystemResource(file))
      .lineMapper(new PassThroughLineMapper())
      .build();
}
```

A expressão entre `#{ }` é avaliada no início do step. No meu teste, a aplicação iniciou sem criar o reader. Ele só foi criado quando o step rodou, com o arquivo daquela execução. O Spring Boot já registra esse escopo.

### Devolva a classe, não a interface

Este detalhe custa horas. **Declare o método com o tipo concreto,** `FlatFileItemReader<String>`. Com `ItemReader<String>`, o mesmo código compilou e falhou ao rodar:

```text
ReaderNotOpenException: Reader must be open before it can be read.
```

Com o `@StepScope`, o Spring Batch recebe um proxy, um objeto que fica no lugar do real e tem o tipo declarado. A interface `ItemReader` não tem o método `open`, e por isso ninguém abre o arquivo.

### O que você pode ler

| Expressão | Conteúdo |
|---|---|
| `#{jobParameters['x']}` | parâmetros passados no início do job |
| `#{jobExecutionContext['x']}` | valores gravados por steps anteriores |
| `#{stepExecutionContext['x']}` | valores deste step, usados em partições |
| `#{stepExecution.stepName}` | dados da execução |

### Passando um valor entre steps

O primeiro step grava no contexto do job, e o segundo recebe:

```java
@Bean
Step count(JobRepository jobRepository) {
  return new StepBuilder("count", jobRepository)
      .tasklet((contribution, context) -> {
        context.getStepContext().getStepExecution().getJobExecution()
            .getExecutionContext().putInt("total", 42);
        return RepeatStatus.FINISHED;
      })
      .build();
}

@Bean
@StepScope
Tasklet report(@Value("#{jobExecutionContext['total']}") Integer total,
               @Value("#{jobParameters['day']}") LocalDate day) {
  return (contribution, context) -> {
    log.info("{} items on {}", total, day);      // 42 items on 2026-12-24
    return RepeatStatus.FINISHED;
  };
}
```

Um parâmetro de data já chega como `LocalDate`, quando você o adiciona com `addLocalDate`.

## Trade-offs

- **Um nome errado dá `null`, e não um erro.** Sem o parâmetro, o meu reader foi criado com `null`, e o step falhou com `Path must not be null`. Use um `validator` no job para recusar o início (veja `spring-batch-job-configuration-attributes`).
- **É uma instância para cada step, não para cada item.** Um dado guardado em um campo continua lá até o fim do step.
- **Guarde valores pequenos no contexto.** Ele é gravado no banco. Para uma lista grande, grave um arquivo ou uma tabela e passe só o nome.
- **Em projetos antigos com XML,** o equivalente é `scope="step"`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", sections 3.4.1-3.4.2, p. 75-78 — doc
- [Spring Batch Reference — Late Binding of Job and Step Attributes](https://docs.spring.io/spring-batch/reference/step/late-binding.html) — doc
- [Spring Batch API — StepScope](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/core/scope/StepScope.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
