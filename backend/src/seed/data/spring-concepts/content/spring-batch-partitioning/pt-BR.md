---
version: 1.1
updatedAt: 2026-12-24
title: "Escalando com Precisão no Spring Batch: Particionando um Step"
summary: Como dividir uma tabela em partes e processá-las ao mesmo tempo, com tempos medidos, um reinício que repete só a parte que falhou e o efeito de partes desiguais.
---
## Objective

Particionar é dividir os dados em partes, como "de 1 a 1.000" e "de 1.001 a 2.000", e processá-las ao mesmo tempo. Cada parte é um step completo, com a sua própria posição. Por isso, é a forma mais segura de acelerar a leitura **e** a gravação. Esta lição mostra o código completo e o que acontece quando as partes são desiguais.

## Use Cases

- Processar mais rápido uma tabela de milhões de linhas.
- Ler vários arquivos ao mesmo tempo.
- Repetir, depois de um erro, só a parte que falhou.

## Deep Dive

Testei tudo com Spring Batch 6.1 e PostgreSQL 17.

### 1. Dividir

```java
@Bean
Partitioner byId(JdbcTemplate jdbc) {
  return gridSize -> {
    long min = jdbc.queryForObject("select coalesce(min(id), 0) from product", Long.class);
    long max = jdbc.queryForObject("select coalesce(max(id), 0) from product", Long.class);
    long size = (max - min) / gridSize + 1;
    Map<String, ExecutionContext> partitions = new HashMap<>();
    for (int i = 0; i < gridSize; i++) {
      var context = new ExecutionContext();
      context.putLong("from", min + i * size);
      context.putLong("to", min + (i + 1) * size - 1);
      partitions.put("part" + i, context);
    }
    return partitions;
  };
}
```

Um `Partitioner` devolve um mapa: o nome de cada parte e os seus limites. Ele não lê os dados.

### 2. Ler só uma parte

```java
@Bean
@StepScope
JdbcPagingItemReader<Long> partReader(DataSource dataSource,
    @Value("#{stepExecutionContext['from']}") long from,
    @Value("#{stepExecutionContext['to']}") long to) throws Exception {
  return new JdbcPagingItemReaderBuilder<Long>()
      .name("partReader")
      .dataSource(dataSource)
      .selectClause("id")
      .fromClause("product")
      .whereClause("id between :from and :to")
      .parameterValues(Map.of("from", from, "to", to))
      .sortKeys(Map.of("id", Order.ASCENDING))
      .rowMapper((rs, row) -> rs.getLong(1))
      .pageSize(500)
      .build();
}
```

O `@StepScope` cria um reader para cada parte, com o seu próprio `from` e `to`.

### 3. Juntar tudo

```java
var executor = new SimpleAsyncTaskExecutor("part-");
executor.setVirtualThreads(true);
executor.setConcurrencyLimit(8);

Step manager = new StepBuilder("manager", jobRepository)
    .partitioner("worker", byId)
    .step(worker)
    .gridSize(8)
    .taskExecutor(executor)
    .build();
```

O `worker` é um step comum, com esse reader e o seu writer.

### Quanto mais rápido fica

20.000 linhas, em chunks de 100, com um writer que leva pelo menos 20 ms por chunk:

| Partes | Tempo |
|---|---|
| 1 | 6,2 s |
| 4 | 1,4 s |
| 8 | 0,8 s |
| 40, sem limite de threads | 0,7 s |

De 8 para 40 quase não houve ganho: o pool tinha 10 conexões. **Quem decide é o número de conexões, não o de threads.**

### O reinício só repete o que falhou

Fiz uma das 4 partes falhar:

| | Partes que rodaram | Linhas processadas |
|---|---|---|
| primeira execução | 4, e uma falhou | 15.000 |
| reinício | **só a que falhou** | 5.000 |

No fim, as 20.000 linhas estavam completas.

### Partes desiguais

A divisão acima supõe que os números estão bem distribuídos. Acrescentei 100 linhas com `id` acima de 1 milhão e usei 4 partes:

| Parte | Linhas |
|---|---|
| 0 | **20.000** |
| 1 e 2 | 0 |
| 3 | 100 |

O tempo voltou para 6,2 segundos, como se não houvesse partição. Quando os números têm buracos, divida pela quantidade de linhas:

```sql
select n, min(id) as "from", max(id) as "to"
from (select id, ntile(8) over (order by id) as n from product) t
group by n;
```

Essa consulta lê o índice inteiro, mas só uma vez.

### Vários arquivos

Use o `MultiResourcePartitioner`: cada arquivo vira uma parte. O reader recebe o caminho em `#{stepExecutionContext['fileName']}`.

### Em vários servidores

O mesmo `Partitioner` funciona com workers em outras máquinas, com `spring-batch-integration`. Só os limites viajam, não os dados. Comece em um servidor: na maioria dos casos, o banco chega ao limite primeiro.

## Trade-offs

- **As partes não podem mexer nas mesmas linhas.** Se mexerem, uma espera a trava da outra, ou há um deadlock.
- **Use mais partes do que threads quando o trabalho varia.** Com 32 partes e 8 threads, uma parte lenta não segura as outras.
- **Os dados podem mudar durante o job.** Uma linha criada depois da divisão, acima do maior `id`, fica para a próxima execução.
- **Cada parte é uma linha no histórico.** Milhares de partes fazem as tabelas do Spring Batch crescerem.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 13, "Scaling and parallel processing", sections 13.5-13.6, "Fine-grained scaling with partitioning" / "Comparing patterns", p. 394-405 — doc
- [Spring Batch Reference — Scaling and Parallel Processing (Partitioning, PartitionHandler, Partitioner, gridSize, binding input data to steps)](https://docs.spring.io/spring-batch/reference/scalability.html) — doc
- [Spring Batch Reference — Externalizing Batch Process Execution (Remote Partitioning, @EnableBatchIntegration builder factories)](https://docs.spring.io/spring-batch/reference/spring-batch-integration/externalizing-execution.html) — doc
- [Spring Batch 6.0 Migration Guide (partition package relocations, JobExplorer to JobRepository, XML namespace deprecation)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Batch API — PartitionHandler (org.springframework.batch.core.partition)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/partition/PartitionHandler.html) — doc
- [Spring Batch API — StepExecutionSplitter (split(StepExecution, int gridSize))](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/partition/StepExecutionSplitter.html) — doc
- [Spring Batch API — org.springframework.batch.core.partition.support (TaskExecutorPartitionHandler, SimplePartitioner, SimpleStepExecutionSplitter)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/partition/support/package-summary.html) — doc
- [Spring Batch API — MultiResourcePartitioner (keyName defaults to "fileName")](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/partition/support/MultiResourcePartitioner.html) — doc
- [Spring Batch API — PartitionStepBuilder (partitioner, step, gridSize, taskExecutor, partitionHandler, splitter, aggregator)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/builder/PartitionStepBuilder.html) — doc
- [Spring Batch API — StepExecutionRequestHandler (setJobRepository, setStepLocator)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/integration/partition/StepExecutionRequestHandler.html) — doc
