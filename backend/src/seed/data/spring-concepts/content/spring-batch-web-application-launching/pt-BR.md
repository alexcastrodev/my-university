---
version: 1.1
updatedAt: 2026-12-24
title: Lançando Jobs do Spring Batch a partir de uma Aplicação Web
summary: Um controller completo que inicia um job do Spring Batch por HTTP, responde 202 na hora e mostra o andamento, e por que devolver o JobExecution direto gera um JSON quebrado.
---
## Objective

Uma aplicação que já está rodando pode iniciar um job quando recebe uma requisição HTTP. Esta lição mostra um controller completo: ele inicia o job, responde na hora e deixa quem chamou acompanhar o andamento.

## Use Cases

- Um botão "importar agora" em uma página de administração.
- Outro sistema que pede um job quando um arquivo está pronto.
- Mostrar ao usuário se a importação terminou.

## Deep Dive

Testei tudo com Spring Boot 4.2 e Spring Batch 6.1.

### Duas configurações antes do código

```properties
spring.batch.job.enabled=false
```

Sem essa propriedade, o Spring Boot roda o job toda vez que a aplicação inicia. E o job precisa rodar em outra thread, com `@BatchTaskExecutor` (veja `spring-batch-job-launcher-api-and-async-launching`). Sem ela, a requisição espera o job inteiro.

### O controller

```java
@RestController
class ImportController {

  record Execution(long id, BatchStatus status) {
    static Execution of(JobExecution e) { return new Execution(e.getId(), e.getStatus()); }
  }

  private final JobOperator jobOperator;
  private final JobRepository jobRepository;
  private final Job importProducts;

  ImportController(JobOperator jobOperator, JobRepository jobRepository, Job importProducts) {
    this.jobOperator = jobOperator;
    this.jobRepository = jobRepository;
    this.importProducts = importProducts;
  }

  @PostMapping("/imports/{date}")
  @ResponseStatus(HttpStatus.ACCEPTED)
  Execution start(@PathVariable LocalDate date) throws Exception {
    return Execution.of(jobOperator.start(importProducts, new JobParametersBuilder()
        .addLocalDate("date", date)
        .toJobParameters()));
  }

  @GetMapping("/executions/{id}")
  Execution status(@PathVariable long id) {
    JobExecution execution = jobRepository.getJobExecution(id);
    if (execution == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }
    return Execution.of(execution);
  }

  @ExceptionHandler(JobInstanceAlreadyCompleteException.class)
  @ResponseStatus(HttpStatus.CONFLICT)
  void alreadyImported() {}
}
```

| Requisição | Resposta |
|---|---|
| `POST /imports/2026-12-24` | `202`, com `{"id":1,"status":"STARTING"}` |
| `GET /executions/1` | `200`, com o status atual |
| `POST` para o mesmo dia, depois de terminar | `409` |
| `GET` de uma execução que não existe | `404` |

O `202` significa "aceito, mas ainda não está pronto". Quem chamou pergunta de novo com o `id`.

### Não devolva o `JobExecution`

Ele tem uma referência ao `JobInstance`, que tem uma referência de volta para as execuções. Quando devolvi o objeto direto, a resposta foi um `200` com 14 KB de **JSON quebrado**, e o erro só apareceu no log. Devolva um record pequeno, como acima.

### Escolha o job no código

Exemplos antigos recebem o nome do job na URL e iniciam qualquer um. Com isso, um usuário consegue iniciar um job que você não queria oferecer. Crie uma rota para cada job. O Spring também valida os parâmetros para você: uma data errada dá `400`.

## Trade-offs

- **Proteja a rota.** Iniciar um job usa CPU, memória e o banco. Exija autenticação e uma permissão específica.
- **Use `POST`, não `GET`.** Navegadores e prévias de links abrem endereços `GET` sozinhos.
- **O job divide o servidor com os usuários.** Se ele for pesado, deixe a requisição só registrar o pedido e rode o job em outro processo.
- **Um deploy interrompe o job.** Veja `spring-batch-stopping-jobs-gracefully`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.4, "Launching from a web application", p. 103-109 — doc
- [Spring Boot Reference — Spring Batch (auto-configuration & running a Job on startup)](https://docs.spring.io/spring-boot/reference/io/spring-batch.html) — doc
- [Spring Batch 6.0 API — JobOperator (start(Job, JobParameters); JobLauncher deprecated)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/core/launch/JobOperator.html) — doc
