---
version: 1.1
updatedAt: 2026-12-24
title: Parando Jobs Spring Batch de Forma Graciosa
summary: Como parar e reiniciar um job do Spring Batch, por que STOPPED pode aparecer com um tasklet ainda trabalhando e como parar os jobs sem perdas durante um deploy.
---
## Objective

Parar bem um job é deixar que ele termine o que começou e continuar depois do mesmo ponto. Esta lição mostra como fazer isso, e três surpresas: o status `STOPPED` pode aparecer com o job **ainda trabalhando**, uma parada mal escrita pode fazer a próxima execução não fazer nada, e um simples deploy deixa o job preso.

## Use Cases

- Parar uma importação que está deixando o banco lento.
- Fazer o deploy de uma versão nova com um job rodando.
- Parar um step quando o disco está quase cheio.

## Deep Dive

Testei tudo com Spring Batch 6.1 e Spring Boot 4.2.

### Pedindo a parada

```java
JobExecution execution = jobRepository.getJobExecution(id);
jobOperator.stop(execution);       // pede a parada
jobOperator.restart(execution);    // depois: continua de onde parou
```

Um step de chunks para entre dois chunks. No meu teste, ele parou com 30 itens gravados. Depois do reinício, eram 80, sem repetir nem perder nenhum.

### `STOPPED` não quer dizer que parou

Em um `Tasklet` com um loop longo, o Spring Batch não consegue interromper o seu código. Mas **o banco mostrou `STOPPED` em 0,1 segundo, e o tasklet continuou trabalhando.** Chamei o `restart` nesse momento, e os dois rodaram ao mesmo tempo.

O seu tasklet precisa saber da parada. Implemente `StoppableTasklet`:

```java
class ImportPages implements StoppableTasklet {

  private volatile boolean stopped;

  @Override
  public RepeatStatus execute(StepContribution contribution, ChunkContext context)
      throws Exception {
    for (int page = 0; page < 60 && !stopped; page++) {
      importPage(page);
    }
    return RepeatStatus.FINISHED;
  }

  @Override
  public void stop() {
    stopped = true;
  }
}

@Bean
@StepScope
ImportPages importPages() {
  return new ImportPages();
}
```

Dois detalhes são obrigatórios. Descobri cada um com um teste que falhou:

- **O `Job` precisa ser um bean.** O `stop` procura o job pelo nome no registro do Spring. Com um job criado dentro de um método, o `stop()` do tasklet nunca foi chamado.
- **Use `@StepScope`.** Sem ele, o mesmo objeto serve a todas as execuções, e `stopped` continua `true`. A execução seguinte terminou como `COMPLETED` **sem importar nada.**

Se o seu código pode ser dividido, há uma opção mais simples: faça uma página por chamada e devolva `RepeatStatus.CONTINUABLE`. O Spring Batch verifica a parada entre as chamadas.

### Em um deploy

Quando o servidor recebe o sinal para encerrar (`SIGTERM`), ninguém para os jobs. Testei com um job rodando:

| | Status no banco | Reinício |
|---|---|---|
| sem nenhum cuidado | `STARTED`, para sempre | `JobRestartException`, até você chamar `recover` |
| com a classe abaixo | `STOPPED` | continuou de onde parou |

```java
@Service
class JobStarter {

  private final JobOperator jobOperator;
  private final Set<JobExecution> started = ConcurrentHashMap.newKeySet();

  JobStarter(JobOperator jobOperator) { this.jobOperator = jobOperator; }

  JobExecution start(Job job, JobParameters parameters) throws Exception {
    started.removeIf(execution -> !execution.isRunning());
    JobExecution execution = jobOperator.start(job, parameters);
    started.add(execution);
    return execution;
  }

  @EventListener(ContextClosedEvent.class)
  void stopAll() throws Exception {
    for (JobExecution execution : started) {
      if (execution.isRunning()) {
        jobOperator.stop(execution);
      }
    }
  }
}
```

Ela só para os jobs **iniciados por este servidor.** Não use `findRunningJobExecutions` para isso: ele devolve os jobs de todos os servidores.

Se o processo foi morto sem aviso, use `jobOperator.recover(execution)` e depois `restart`.

### Parando por dentro

```java
class StopWhenFull implements ItemReadListener<Product>, StepExecutionListener {

  private StepExecution stepExecution;

  @Override
  public void beforeStep(StepExecution stepExecution) { this.stepExecution = stepExecution; }

  @Override
  public void afterRead(Product item) {
    if (diskIsAlmostFull()) {
      stepExecution.setTerminateOnly();
    }
  }
}
```

Testei com chunks de 10 e a parada no item 25: o step gravou 30 e terminou como `STOPPED`. O chunk que tinha começado foi concluído. Em um tasklet, chame o mesmo método em `context.getStepContext().getStepExecution()`.

## Trade-offs

- **O `setTerminateOnly()` é melhor do que uma exceção.** Uma exceção marca o job como `FAILED`, e um step que pula erros pode ignorá-la.
- **Chunks grandes demoram mais para parar.** O atual sempre termina antes.
- **O `abandon` é definitivo.** A execução não pode ser reiniciada. Use só quando você não quer continuar.
- **O Kubernetes espera 30 segundos** antes de matar o processo. Se um chunk leva mais, aumente o `terminationGracePeriodSeconds`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.5, "Stopping jobs gracefully", p. 109-116 — doc
- [Spring Batch Reference — Running a Job (`JobOperator`)](https://docs.spring.io/spring-batch/reference/job/running.html) — doc
- [Spring Batch Reference — Controlling Step Flow (`BatchStatus`: `STOPPING`/`STOPPED`)](https://docs.spring.io/spring-batch/reference/step/controlling-flow.html) — doc
- [Spring Batch API — `JobOperator` (`stop(JobExecution)`; `stop(long)` deprecated for removal)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/JobOperator.html) — doc
- [Spring Batch API — `StepExecution.setTerminateOnly()`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/StepExecution.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
