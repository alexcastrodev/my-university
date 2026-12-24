---
version: 1.1
updatedAt: 2026-12-24
title: Fluxo Não Linear e Identidade de JobInstance no Spring Batch
summary: Como um JobExecutionDecider roteia o fluxo de um job com base no resultado de um step, como a identidade de uma JobInstance é derivada do job mais seus JobParameters identificadores, e por que o JobLauncher está depreciado no Spring Batch 6.0 em favor do JobOperator.
---
## Objective

Um job Spring Batch é uma sequência de steps, mas dois conceitos a mais tornam essa sequência útil em produção: fluxo não linear permite que um job ramifique com base em como um step realmente terminou (não só "próximo"), e o modelo JobInstance/JobExecution dá a cada execução uma identidade estrita, para que o Spring Batch consiga distinguir "o mesmo job, rodado de novo" de "a mesma execução, tentada novamente depois de uma falha."

## Use Cases

- Um job que se comporta diferente dependendo do resultado — por exemplo, pular um step de relatório se um step anterior reportou que nada foi pulado, mas rodá-lo se algo foi.
- Lançar o mesmo job de importação diária com um parâmetro `date` e poder confiar que "27 de junho" só se refere a uma execução específica, não importa quantas vezes alguém tente lançá-lo.
- Distinguir uma tentativa genuína de re-execução (deveria falhar, porque 27 de junho já foi concluído) de um retry legítimo depois que um arquivo corrompido foi corrigido (uma nova execução da mesma instância, antes de ela ter sido concluída).

## Deep Dive

### Escolhendo o caminho com um decider

Este job só gera um relatório quando algum item foi pulado:

```java
@Bean
JobExecutionDecider skippedDecider() {
  return (jobExecution, stepExecution) ->
      new FlowExecutionStatus(stepExecution.getSkipCount() > 0 ? "SKIPPED" : "CLEAN");
}

@Bean
Job importProducts(JobRepository jobRepository, JobExecutionDecider skippedDecider,
    Step readWrite, Step generateReport, Step sendReport, Step clean) {
  return new JobBuilder("importProducts", jobRepository)
      .start(readWrite)
      .next(skippedDecider).on("SKIPPED").to(generateReport)
      .from(skippedDecider).on("*").to(clean)
      .from(generateReport).next(sendReport).next(clean)
      .end()
      .build();
}
```

O `on("SKIPPED")` compara o texto que o decider devolveu. O `*` significa qualquer outro valor. Testei: com itens pulados, os quatro steps rodaram. Todo valor precisa de um caminho. **Termine sempre com `on("*")`.**

### O que identifica uma execução

O nome do job e os seus parâmetros identificam um `JobInstance`. Um parâmetro com `false` é só informação e não conta:

```java
new JobParametersBuilder()
    .addString("date", "2026-12-24")
    .addString("requestedBy", "maria", false)   // false: não identifica
    .toJobParameters();
```

### O que acontece quando você inicia de novo

Testei cada caso com o Spring Batch 6.1:

| Caso | Resultado |
|---|---|
| mesmos parâmetros, e a anterior terminou | `JobInstanceAlreadyCompleteException` |
| mesmos parâmetros, e a anterior falhou | continua do step que falhou |
| só muda um parâmetro que não identifica | `JobInstanceAlreadyCompleteException` |
| sem parâmetros, pela segunda vez | `JobInstanceAlreadyCompleteException` |

A última linha mudou. Em versões antigas, um job sem parâmetros podia rodar várias vezes. Coloque uma data ou outro parâmetro em todo job que se repete.

Se a execução anterior ainda está rodando, a exceção é `JobExecutionAlreadyRunningException`. Isso também acontece quando o processo foi morto: o banco continua dizendo que ele está rodando. Testei este caso. Primeiro, confirme que o processo parou mesmo. Depois:

```java
JobExecution stuck = jobRepository.getLastJobExecution("importProducts", parameters);
jobOperator.recover(stuck);                    // STARTED vira FAILED
jobOperator.start(importProducts, parameters); // continua do step que parou
```

## Trade-offs

- **Um parâmetro marcado por engano como não identificador bloqueia o job.** Se a data não identifica, a execução de amanhã é vista como igual à de hoje.
- **Um parâmetro identificador novo impede o reinício.** Com a hora atual como parâmetro, cada início é uma execução nova, e nada continua de onde parou.
- **Muitas decisões deixam o job difícil de ler.** Se houver mais de duas ou três, considere jobs separados.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 2, "Spring Batch concepts", sections 2.3.1 (non-linear flow) and 2.3.2 (job instances and executions), p. 44-50 — doc
- [Spring Batch Reference — Controlling Step Flow (conditional flow, JobExecutionDecider)](https://docs.spring.io/spring-batch/reference/step/controlling-flow.html) — doc
- [Spring Batch Reference — Domain Language (JobInstance, JobParameters, identifying flag)](https://docs.spring.io/spring-batch/reference/domain.html) — doc
- [Spring Batch 6.0 Migration Guide — JobLauncher deprecated in favor of JobOperator](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
