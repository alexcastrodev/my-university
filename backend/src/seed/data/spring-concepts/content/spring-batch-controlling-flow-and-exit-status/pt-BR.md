---
version: 1.1
updatedAt: 2026-12-24
title: "Controlando o Fluxo de um Job no Spring Batch: BatchStatus vs. ExitStatus"
summary: Como um job do Spring Batch escolhe o próximo step, por que on("FAILED") pode fazer um job que falhou terminar como COMPLETED e como reagir a uma falha sem perder o reinício.
---
## Objective

Um job pode escolher o próximo step de acordo com o resultado do anterior. Esta lição mostra como, e um perigo que está em muitos exemplos: quando você diz o que fazer em caso de falha, **o job que falhou pode terminar como `COMPLETED`** e não pode mais ser reiniciado.

## Use Cases

- Terminar cedo quando não há arquivo para importar.
- Enviar um relatório quando a importação falha.
- Pular um step que não é necessário hoje.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### Sem condições, a falha já é bem tratada

O `.start(prepare).next(load).next(clean)` para no primeiro step que falha. O job fica `FAILED`, e o reinício continua do `load`. Para a maioria dos jobs, é isso que você quer.

### O exemplo comum que esconde a falha

```java
.start(prepare).next(load)
.on("FAILED").to(report)
.from(load).on("*").to(clean)
.from(report).next(clean)
.end()
```

Parece certo: se o `load` falhar, faça um relatório e limpe. Rodei com um `load` que falha:

| Fluxo | Status do job | Reinício |
|---|---|---|
| sem condições | `FAILED` | roda `load` e `clean` |
| o exemplo acima | **`COMPLETED`** | **recusado: já terminou** |
| o mesmo, com `.from(report).on("*").fail()` | `FAILED` | **não roda nada**, e falha de novo |
| `.on("FAILED").fail()`, sem o relatório | `FAILED` | roda `load` e `clean` |

Quando você escreve `on("FAILED")`, o Spring Batch entende que a falha foi resolvida. O status do job passa a ser o do **último** step. No terceiro caso, o reinício encontra o `report` como último step, que já terminou, e não tem nada a fazer.

### Para reagir a uma falha, use um listener

```java
@Bean
Job importProducts(JobRepository jobRepository, Step prepare, Step load, Step clean,
    ReportOnFailure reportOnFailure) {
  return new JobBuilder("importProducts", jobRepository)
      .listener(reportOnFailure)
      .start(prepare)
      .next(load)
      .next(clean)
      .build();
}

@Component
class ReportOnFailure implements JobExecutionListener {
  @Override
  public void afterJob(JobExecution execution) {
    if (execution.getStatus() == BatchStatus.FAILED) {
      sendReport(execution);
    }
  }
}
```

O relatório é enviado, o job continua `FAILED`, e o reinício funciona. Eu testei.

### Quando as condições são a escolha certa

Use para um resultado normal com dois caminhos possíveis. Por exemplo, hoje não há arquivo:

```java
.tasklet((contribution, context) -> {
  if (Files.notExists(input)) {
    contribution.setExitStatus(new ExitStatus("NO INPUT"));
  }
  return RepeatStatus.FINISHED;
})
```

```java
.start(check)
.on("NO INPUT").end()
.from(check).on("FAILED").fail()
.from(check).on("*").to(load)
.end()
```

O `end()` termina o job como `COMPLETED`. O `on` compara o **código de saída** do step, que é um texto que você pode escolher. Ele é diferente do status, que é sempre um dos valores de `BatchStatus`.

### Três regras para as condições

- **O `*` inclui `FAILED`.** Só com `.on("*").to(clean)`, um step que falhou seguiu para o `clean`, e o job terminou como `COMPLETED`. Escreva sempre `.on("FAILED").fail()`.
- **Todo resultado precisa de um caminho.** Se nenhum combina, o job falha com `Next state not found in flow`.
- **A ordem não importa.** O padrão mais específico vence.

## Trade-offs

- **Um erro de digitação no código não é detectado.** `"NO INPUT"` e `"NO_INPUT"` são diferentes, e o compilador não avisa. Use uma constante.
- **Teste a falha, não só o sucesso.** Faça cada step falhar em um teste e verifique o status do job e o reinício.
- **Muitas condições deixam um job difícil de entender.** Considere dois jobs, ou um `if` dentro de um step.
- **Para uma decisão que não pertence a um step,** existe o `JobExecutionDecider`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 10, "Controlling execution", sections 10.1-10.2, "A complex flow…" / "Driving the flow of a job", p. 278-287 — doc
- [Spring Batch Reference — Controlling Step Flow (Batch Status vs. Exit Status, conditional flow, JobExecutionDecider)](https://docs.spring.io/spring-batch/reference/step/controlling-flow.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecated in favor of Java configuration](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
