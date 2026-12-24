---
version: 1.1
updatedAt: 2026-12-24
title: Listeners do Spring Batch: Interceptando Eventos de Job, Step e Item
summary: Como enviar alertas e registrar itens pulados com os listeners do Spring Batch, por que um ChunkListener antigo nunca é chamado no step atual e como parar de verdade um job a partir do afterStep.
---
## Objective

Um listener é um código que o Spring Batch chama em certos momentos: quando o job termina, quando um item é pulado, quando um chunk é gravado. Com ele, você envia alertas e registra problemas sem mudar o reader nem o writer. Esta lição mostra também dois casos em que o listener não faz o que parece fazer.

## Use Cases

- Enviar um alerta quando um job falha.
- Registrar cada item pulado, para alguém corrigir.
- Fazer um step falhar quando o arquivo estava vazio.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### Qual usar

| Listener | Quando é chamado |
|---|---|
| `JobExecutionListener` | antes e depois do job |
| `StepExecutionListener` | antes e depois do step |
| `ChunkListener` | antes e depois de cada chunk |
| `ItemReadListener`, `ItemProcessListener`, `ItemWriteListener` | em cada item ou escrita |
| `SkipListener` | quando um item é pulado |

Todos os métodos têm uma implementação vazia. Escreva só os que você precisa.

### Alertar quando um job falha

```java
class NotifyOnFailure implements JobExecutionListener {

  @Override
  public void afterJob(JobExecution execution) {
    if (execution.getStatus() == BatchStatus.FAILED) {
      alerts.send(execution.getJobInstance().getJobName(), execution.getAllFailureExceptions());
    }
  }
}
```

Registre com `.listener(...)` no `JobBuilder`. O `afterJob` roda depois de um sucesso e de uma falha, então confira o status.

### Registrar os itens pulados

```java
class SkipLogger implements SkipListener<Product, Product> {

  @Override
  public void onSkipInRead(Throwable t) {
    log.warn("line skipped: {}", t.getMessage());
  }

  @Override
  public void onSkipInProcess(Product item, Throwable t) {
    log.warn("{} skipped in the processor", item.id(), t);
  }

  @Override
  public void onSkipInWrite(Product item, Throwable t) {
    log.warn("{} skipped in the writer", item.id(), t);
  }
}
```

Registre com `.skipListener(...)` ou `.listener(...)` no step.

### Com anotações, sem interface

```java
class ProductAudit {

  @AfterWrite
  void written(Chunk<? extends Product> chunk) { ... }

  @OnSkipInProcess
  void skipped(Product item, Throwable t) { ... }
}
```

Entregue o objeto a `.listener(new ProductAudit())`. Funciona do mesmo jeito.

### `ChunkListener` antigo: compila, mas nunca é chamado

A interface tem duas versões dos mesmos métodos. As antigas recebem um `ChunkContext`. As atuais recebem o `Chunk`:

| Método escrito | No step antigo, `chunk(n, tm)` | No step atual, `chunk(n)` |
|---|---|---|
| `beforeChunk(ChunkContext)` | chamado | **nunca é chamado** |
| `beforeChunk(Chunk)` | não é usado | chamado |

Ao levar um step para a API atual, troque também o listener. O compilador não dá erro.

### Devolver `FAILED` não para o job

O `afterStep` pode mudar o resultado final do step. Mas devolvi só `ExitStatus.FAILED`, e **o step seguinte rodou, e o job terminou como `COMPLETED`.** Para parar, mude também o status:

```java
@Override
public ExitStatus afterStep(StepExecution execution) {
  if (execution.getReadCount() == 0) {
    execution.setStatus(BatchStatus.FAILED);     // isto para o job
    return ExitStatus.FAILED;
  }
  return null;                                   // não muda o resultado
}
```

Com o `setStatus`, o job terminou como `FAILED`, e o step seguinte não rodou.

## Trade-offs

- **Uma exceção no listener tem um efeito diferente em cada lugar.** Em `beforeJob`, o job falhou. Em `afterJob` e `afterStep`, o erro só foi para o log, e o job terminou como `COMPLETED`. Não faça neles uma verificação obrigatória lançando uma exceção.
- **Um alerta no `afterJob` não cobre um processo que foi morto.** Ninguém chama o listener nesse caso. Monitore também, de fora, se o job terminou no horário.
- **Um listener por item roda milhões de vezes.** Prefira um por chunk ou por step.
- **`onReadError` não é `onSkipInRead`.** O primeiro é chamado a cada erro. O segundo, só quando o item foi mesmo ignorado.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", section 3.4.3, "Using listeners to provide additional processing", p. 78-83 — doc
- [Spring Batch Reference — Intercepting Step Execution (listener interfaces and annotations)](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/intercepting-execution.html) — doc
- [Spring Batch API — Deprecated List (RepeatListenerSupport removal)](https://docs.spring.io/spring-batch/docs/current/api/deprecated-list.html) — doc
- [Spring Framework API — RetryListener (org.springframework.core.retry)](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/core/retry/RetryListener.html) — doc
