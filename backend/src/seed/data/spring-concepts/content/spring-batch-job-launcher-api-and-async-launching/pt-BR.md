---
version: 1.1
updatedAt: 2026-12-24
title: A API de Launcher do Spring Batch: Lançamentos de Job Síncronos vs. Assíncronos
summary: Como o jobOperator.start espera o job por padrão, como o @BatchTaskExecutor o roda em outra thread e o que muda no status devolvido e no limite de jobs simultâneos.
---
## Objective

O `jobOperator.start(...)` espera o job terminar. Isso é certo para um programa que só roda o job e errado para uma requisição web. Esta lição mostra como iniciar um job em outra thread e o que muda para o código que o chamou.

## Use Cases

- Iniciar um job a partir de um botão em uma página, sem prender a requisição.
- Limitar quantos jobs rodam ao mesmo tempo.
- Acompanhar um job que já está rodando.

## Deep Dive

Testei tudo com Spring Batch 6.1 e Spring Boot 4.2.

### O padrão: esperar até o fim

```java
JobExecution execution = jobOperator.start(importProducts, parameters);
// aqui o job já terminou
```

Chamei isso de uma requisição HTTP, com um job de 6 segundos. **A requisição levou 6,4 segundos.** Com muitas requisições assim, o servidor fica sem threads para as outras.

### Em outra thread

Declare um `TaskExecutor` com `@BatchTaskExecutor`. O Spring Boot o entrega ao `JobOperator`:

```java
@Bean
@BatchTaskExecutor
TaskExecutor batchExecutor() {
  var executor = new SimpleAsyncTaskExecutor("batch-");
  executor.setConcurrencyLimit(4);
  return executor;
}
```

A mesma requisição passou a levar 0,06 segundo. O job continua em uma thread `batch-`.

```mermaid
sequenceDiagram
    participant C as Seu código
    participant O as JobOperator
    participant T as thread batch-
    C->>O: start(job, parameters)
    O->>T: roda o job
    O-->>C: JobExecution (STARTING)
    T-->>T: trabalha
    C->>O: depois, pergunta o status
```

### O valor devolvido muda de significado

| | Sem executor | Com executor |
|---|---|---|
| o `start` devolve | depois do fim | na hora |
| status na resposta | `COMPLETED` ou `FAILED` | `STARTING` |
| erro dentro do job | no status | no status, **mais tarde** |

Com o executor, voltar sem uma exceção não quer dizer sucesso. Guarde o `id` e pergunte o status:

```java
JobExecution current = jobRepository.getJobExecution(id);
```

### O limite de jobs

Com `setConcurrencyLimit(4)`, o quinto `start` **espera** uma vaga. Testei com limite 2: a chamada que passou do limite ficou presa por 1 segundo, até um job terminar. Isso protege o servidor, mas a requisição volta a esperar. Se você prefere um erro, use `setRejectTasksWhenLimitReached(true)`.

## Trade-offs

- **Não use o executor em um programa que só roda um job.** Nele, esperar é o que você quer. O código de saída depende do resultado final.
- **Um job no servidor web usa a memória e a CPU dele.** Um job pesado merece um processo próprio.
- **Quando o servidor para, o job para também.** Veja `spring-batch-stopping-jobs-gracefully` antes de colocar isto em produção.
- **Em código antigo,** você vai encontrar `SimpleJobLauncher` e `jobLauncher.run(...)`. O primeiro não existe mais, e o segundo está depreciado desde a versão 6.0.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.1, "Launching concepts", p. 88-92 — doc
- [Spring Batch API — JobOperator (6.0)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/JobOperator.html) — doc
- [Spring Batch API — TaskExecutorJobOperator](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/support/TaskExecutorJobOperator.html) — doc
- [Spring Batch 6.0 Migration Guide — JobLauncher deprecated in favor of JobOperator](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
