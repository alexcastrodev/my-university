---
version: 1.1
updatedAt: 2026-12-24
title: Escalando o Spring Batch Localmente: Steps Multithreaded e Flows Paralelos
summary: Como escolher entre threads em um step, steps em paralelo e partições, com tempos medidos, e por que o chunking local perde itens quando o job é reiniciado.
---
## Objective

Quando um job demora demais, há várias formas de fazer mais de uma coisa ao mesmo tempo. Cada uma resolve um problema diferente. Esta lição ajuda a escolher, com tempos medidos, e avisa sobre uma opção que **perde dados em um reinício**.

## Use Cases

- Importar produtos e clientes ao mesmo tempo.
- Acelerar um step que espera uma API.
- Decidir entre threads e partições.

## Deep Dive

Testei tudo com Spring Batch 6.1 e PostgreSQL 17.

### Primeiro descubra o que é lento

| O que leva o tempo | Solução |
|---|---|
| gravar linha por linha | gravar em grupos (`spring-batch-database-item-writers`) |
| o processor espera uma API | threads no step |
| ler e gravar uma tabela muito grande | partições (`spring-batch-partitioning`) |
| duas importações sem relação | steps em paralelo |

A primeira linha não usa nenhuma thread e costuma dar o maior ganho. Comece por ela.

### Threads em um step: só o processor

```java
.reader(reader)
.processor(callPartner)
.writer(writer)
.taskExecutor(executor)
```

No step atual, o `taskExecutor` roda **só o processor** em paralelo. A leitura e a gravação continuam em uma thread, na ordem original. Isso o torna seguro: um reader comum funciona, e o reinício também.

Com 200 itens e chamadas de 50 ms, o tempo caiu de 11,3 para 0,7 segundo, com 20 threads. Se o seu processor é rápido, o ganho é zero.

Uma mudança fácil de não notar: com o `taskExecutor`, o `ChunkListener` **não é chamado**. Contei 2 chamadas sem ele e 0 com ele.

Nos livros e no Spring Batch 5, chunks inteiros rodavam em paralelo, e o reader precisava estar preparado para isso. O conselho sobre o `SynchronizedItemStreamReader` vem daí.

### Steps em paralelo: `split`

```java
@Bean
Job importAll(JobRepository jobRepository, Step products, Step customers, Step report) {
  Flow first = new FlowBuilder<SimpleFlow>("products").start(products).build();
  Flow second = new FlowBuilder<SimpleFlow>("customers").start(customers).build();
  Flow both = new FlowBuilder<SimpleFlow>("both")
      .split(new SimpleAsyncTaskExecutor("split-"))
      .add(first, second)
      .build();
  return new JobBuilder("importAll", jobRepository).start(both).next(report).end().build();
}
```

O `report` começa quando os dois terminam. Testei três fluxos, de 1, 0,2 e 1 segundo, em que o curto falha:

| Execução | O que rodou | Tempo |
|---|---|---|
| primeira | os outros dois terminaram, e o job ficou `FAILED` | 1,0 s |
| reinício | só o que tinha falhado, e o step final | 0,2 s |

### Chunking local: cuidado com o reinício

O `ChunkTaskExecutorItemWriter`, da versão 6.1, entrega chunks inteiros a um grupo de threads. É rápido, mas o reader não espera o resultado. Testei 1.000 itens com um chunk que falha:

| Execução | Status | Linhas no banco |
|---|---|---|
| primeira | `FAILED` | 990 |
| reinício | **`COMPLETED`** | **990** |

Os 10 itens se perderam: quando o erro apareceu, o reader já tinha salvado uma posição mais à frente. Use só se você puder rodar tudo de novo do zero. Para gravar em paralelo com um reinício seguro, use partições.

## Trade-offs

- **O banco é o limite.** Cada thread que grava precisa de uma conexão. Mais threads do que conexões só criam uma fila.
- **Em um `split`, uma falha não para os outros.** Eles vão até o fim, e só então o job falha.
- **Dois steps paralelos não podem depender um do outro.** Se um lê o que o outro grava, coloque-os em sequência.
- **Meça antes e depois.** Com um processor rápido, a troca entre threads pode deixar o step mais lento.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 13, "Scaling and parallel processing", sections 13.1-13.4, "The scaling model" / "Multithreaded steps" / "Parallelizing processing (single machine)", p. 374-386 — doc
- [Spring Batch Reference — Scaling and Parallel Processing (Multi-threaded Step, Parallel Steps)](https://docs.spring.io/spring-batch/reference/scalability.html) — doc
- [Spring Batch 6.0 Migration Guide (XML namespace deprecation, new chunk-oriented model)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Batch API — SynchronizedItemStreamReader (org.springframework.batch.infrastructure.item.support)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/support/SynchronizedItemStreamReader.html) — doc
- [Spring Framework API — SimpleAsyncTaskExecutor (setVirtualThreads, concurrencyLimit)](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/core/task/SimpleAsyncTaskExecutor.html) — doc
