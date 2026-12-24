---
version: 1.1
updatedAt: 2026-12-24
title: "Spring Batch Restart e Recovery: Retomando Jobs que Falharam de Onde Pararam"
summary: Como um job do Spring Batch continua do item em que parou, quais steps rodam de novo, por que mudar a entrada antes do reinício duplica dados e o que significa cada recusa.
---
## Objective

Quando um job falha no meio, você não precisa começar do zero. O Spring Batch sabe quais steps terminaram e em qual item parou. Esta lição mostra como o reinício funciona e a forma mais simples de quebrá-lo: mudar o arquivo de entrada antes de reiniciar.

## Use Cases

- Continuar uma importação de horas depois de corrigir o erro.
- Baixar o arquivo de novo no reinício, mesmo que esse step já tenha terminado.
- Recuperar um job cujo servidor foi desligado.

## Deep Dive

Testei tudo com Spring Batch 6.1 e PostgreSQL 17.

### Como reiniciar

```java
JobExecution failed = jobRepository.getJobExecution(id);
JobExecution next = jobOperator.restart(failed);
```

Iniciar o job de novo com **os mesmos parâmetros** tem o mesmo efeito. Com outros parâmetros, é uma execução nova, desde o início.

### O que roda de novo

Um job com dois steps falhou no segundo, no item 12 de 20, com chunks de 5:

| Step | Primeira execução | Reinício |
|---|---|---|
| `prepare` | terminou | **não roda** |
| `import` | 10 itens gravados | continua do item 11 |

A posição é salva em cada commit, junto com os dados. Por isso, nenhum item se perde nem se repete.

### Um step que precisa rodar sempre

Se o primeiro step baixa o arquivo, o reinício pode precisar dele de novo, por exemplo em outro servidor:

```java
@Bean
Step downloadFile(JobRepository jobRepository, Tasklet download) {
  return new StepBuilder("downloadFile", jobRepository)
      .tasklet(download)
      .allowStartIfComplete(true)
      .build();
}
```

### Não mude a entrada antes de reiniciar

A posição é só um número: "já li 2". Testei uma lista com `a, b, c, d, e, f`. O job falhou no `d`. Antes do reinício, coloquei um item novo no **início**:

```text
gravados: a, b, b, c, d, e, f
```

O `b` foi gravado duas vezes, e o item novo nunca foi lido. Nenhum erro apareceu.

- **Para corrigir uma linha ruim,** mude-a no lugar, sem acrescentar nem remover linhas.
- **Para acrescentar itens,** use outro arquivo e uma execução nova.
- **Ao ler de uma tabela,** ordene por uma chave que não muda.

### Quando o reinício é recusado

| Mensagem | Motivo | O que fazer |
|---|---|---|
| `JobInstanceAlreadyCompleteException` | já terminou bem | nada, ou use parâmetros novos |
| `JobExecutionAlreadyRunningException` ou `JobRestartException` | o banco diz que ainda está rodando | se o processo morreu, `jobOperator.recover(execution)` e depois `restart` |
| `StartLimitExceededException` | passou do `startLimit` do step | inicie com parâmetros novos |
| `JobInstance already exists and is not restartable` | o job usa `preventRestart()` | inicie com parâmetros novos |

**Antes de usar o `recover`, confirme que o processo morreu mesmo.** Com dois processos rodando o mesmo job, os dados são gravados duas vezes.

### Duas configurações que limitam o reinício

- **`startLimit(3)`** no step impede a quarta tentativa. Depois disso, essa execução nunca mais pode terminar.
- **`preventRestart()`** no job impede qualquer reinício. Use quando repetir é pior do que parar, como em um pagamento sem identificador.

## Trade-offs

- **O reinício precisa do histórico em um banco.** Por padrão, o `spring-boot-starter-batch` o guarda só na memória (veja `spring-batch-job-repository-database-configuration`).
- **Um efeito externo não é desfeito.** Um e-mail de um chunk que falhou será enviado de novo.
- **O seu próprio reader precisa salvar a posição.** Veja `spring-batch-custom-and-service-readers`.
- **Treine o reinício antes de precisar dele.** Interrompa o job em um teste, reinicie e compare os totais.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 8, "Implementing bulletproof jobs", section 8.4, "Restart on error", p. 242-250 — doc
- [Spring Batch Reference — Configuring a Step for Restart (allowStartIfComplete, startLimit)](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/restart.html) — doc
- [Spring Batch Reference — Configuring a Job (preventRestart, restartability)](https://docs.spring.io/spring-batch/reference/job/configuring-job.html) — doc
- [Spring Batch API — JobOperator (restart(JobExecution); restart(long) deprecated; recover)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/JobOperator.html) — doc
- [Spring Batch API — ItemStream (org.springframework.batch.infrastructure.item)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/ItemStream.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
