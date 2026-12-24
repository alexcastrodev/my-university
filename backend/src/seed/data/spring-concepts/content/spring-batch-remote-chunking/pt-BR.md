---
version: 1.1
updatedAt: 2026-12-24
title: "Remote Chunking: Escalando um Step Entre Máquinas"
summary: Como o chunking remoto funciona no Spring Batch 6.1 com o novo builder do manager, por que o reinício espera respostas perdidas e quando uma opção mais simples basta.
---
## Objective

No chunking remoto, um processo lê os itens e os envia por uma fila. Outros servidores processam e gravam. Esta lição mostra como isso funciona no Spring Batch 6.1, por que o reinício é delicado e por que quase sempre existe uma opção mais simples.

## Use Cases

- Um cálculo muito pesado para cada item, que não cabe em um servidor.
- Dados que só um processo consegue ler, como um arquivo único.
- Entender um sistema existente que usa esse modelo.

## Deep Dive

Testei o código com Spring Batch 6.1, com filas na memória e PostgreSQL 17. Em produção, a fila é externa, como RabbitMQ ou Kafka.

### Como funciona

```mermaid
flowchart LR
    R["manager: lê"] -->|chunks| Q1["fila de pedidos"]
    Q1 --> W1["worker 1"]
    Q1 --> W2["worker 2"]
    W1 -->|resultados| Q2["fila de respostas"]
    W2 -->|resultados| Q2
    Q2 --> R
```

Os **itens** viajam na fila. Por isso, só vale a pena quando processar custa muito mais do que enviar.

### Antes: existe algo mais simples?

| Situação | Opção mais simples |
|---|---|
| o processor espera uma API | threads no mesmo processo: 11,3 s viraram 0,7 s no meu teste |
| os dados estão em uma tabela | partições: nada viaja além dos limites (`spring-batch-partitioning`) |
| os itens chegam o dia todo | um consumidor comum da fila, sem Spring Batch |

O chunking remoto fica para o caso em que a CPU de um servidor não basta **e** os dados não podem ser divididos.

### O manager

```java
@Bean
Step manager(JobRepository jobRepository, PlatformTransactionManager transactionManager,
    ItemReader<Product> reader, MessageChannel requests, SubscribableChannel replies) {
  return new RemoteChunkingManagerBuilder("manager", jobRepository)
      .outputChannel(requests)
      .inputChannel(replies)
      .<Product, Product>chunk(100)
      .reader(reader)
      .transactionManager(transactionManager)
      .build();
}
```

O `RemoteChunkingManagerBuilder` é da versão 6.1. O `RemoteChunkingManagerStepBuilder`, que aparece na maioria dos exemplos, está depreciado e será removido na versão 7.

### O worker

```java
@Bean
IntegrationFlow worker(ItemProcessor<Product, Product> processor, ItemWriter<Product> writer,
    MessageChannel requests, MessageChannel replies) {
  return new RemoteChunkingWorkerBuilder<Product, Product>()
      .itemProcessor(processor)
      .itemWriter(writer)
      .inputChannel(requests)
      .outputChannel(replies)
      .build();
}
```

A transação do worker é sua: coloque `@Transactional` no método que grava. A dependência é `spring-batch-integration`.

### Quando um chunk falha

Testei 1.000 itens em chunks de 10, com um chunk que falha no worker:

| Momento | Resultado |
|---|---|
| primeira execução | `FAILED`, com 160 linhas gravadas |
| reinício | **esperou respostas antigas e não avançou em 50 segundos** |

O manager salva quantas respostas faltam. No reinício, ele primeiro espera por elas. Se uma resposta se perdeu, ele espera até o tempo acabar e falha com `Timed out waiting for back log on open`.

- **As duas filas precisam guardar as mensagens em disco.** Uma fila na memória as perde quando o servidor reinicia.
- **A gravação precisa aceitar repetição.** A fila pode entregar o mesmo chunk duas vezes (veja `spring-batch-transaction-patterns`).
- **O `maxWaitTimeouts` precisa cobrir o chunk mais lento.** Com o valor 3, um job sem nenhum erro ficou `FAILED` no meu teste, porque o manager desistiu antes dos últimos chunks.

## Trade-offs

- **É um sistema distribuído.** Você precisa publicar, monitorar e atualizar o manager, os workers e a fila. As versões das classes precisam combinar.
- **O reader é o limite.** Só existe um. Se a leitura é a parte lenta, mais workers não ajudam.
- **A ordem não é garantida.** Os chunks terminam em qualquer sequência.
- **Compare os totais no fim.** Conte o que foi lido e o que está no banco.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 13, "Scaling and parallel processing", section 13.4 "Remote chunking (multiple machines)", p. 387-394 — [Manning](https://www.manning.com/books/spring-batch-in-action) — doc
- [Spring Batch Reference — Scaling and Parallel Processing (Remote Chunking, Local Chunking, Remote Step, Partitioning)](https://docs.spring.io/spring-batch/reference/scalability.html) — doc
- [Spring Batch Reference — Spring Batch Integration: Externalizing Batch Process Execution (Remote Chunking manager/worker configuration, @EnableBatchIntegration)](https://docs.spring.io/spring-batch/reference/spring-batch-integration/externalizing-execution.html) — doc
- [Spring Batch 6.0 Migration Guide (ChunkHandler → ChunkRequestHandler, ChunkProvider/ChunkOrientedTasklet deprecation, new chunk model)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Batch API — org.springframework.batch.integration.chunk package summary (ChunkRequestHandler, ChunkProcessorChunkRequestHandler, ChunkTaskExecutorItemWriter)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/integration/chunk/package-summary.html) — doc
- [Spring Batch API — RemoteChunkingManagerStepBuilder (inputChannel, outputChannel, throttleLimit, maxWaitTimeouts)](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/integration/chunk/RemoteChunkingManagerStepBuilder.html) — doc
- [Spring Batch API — RemoteChunkingWorkerBuilder (build() returns an IntegrationFlow)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/integration/chunk/RemoteChunkingWorkerBuilder.html) — doc
- [Spring Batch API — ChunkProcessor (process(Chunk, StepContribution) new in 6.0; old argument order deprecated)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/item/ChunkProcessor.html) — doc
