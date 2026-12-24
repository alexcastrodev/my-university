---
version: 1.1
updatedAt: 2026-12-24
title: Compartilhando Dados Entre Steps e Externalizando Flows no Spring Batch
summary: Como passar um valor de um step para o próximo com o ExecutionContext do job, para que ele sobreviva a um reinício, e por que o contexto do step entrega null.
---
## Objective

Um step cria um identificador, e o próximo precisa dele. Um campo em uma classe parece bastar, mas ele se perde quando o job é reiniciado. Esta lição mostra onde guardar esse valor, para que ele sobreviva a um reinício, e o que não deve ser guardado lá.

## Use Cases

- Criar o registro de uma importação e usar o `id` nos steps seguintes.
- Passar o nome de um arquivo baixado para o step que o lê.
- Continuar depois de um reinício com os mesmos valores.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### Grave no contexto do job

```java
@Bean
Step createImport(JobRepository jobRepository, ImportService service) {
  return new StepBuilder("createImport", jobRepository)
      .tasklet((contribution, context) -> {
        contribution.getStepExecution().getJobExecution().getExecutionContext()
            .putString("importId", service.create());
        return RepeatStatus.FINISHED;
      })
      .build();
}
```

O `ExecutionContext` é um mapa que o Spring Batch salva no banco. Há dois:

| Contexto | Quem vê |
|---|---|
| do step | só o próprio step, também no reinício |
| do **job** | todos os steps seguintes |

### Leia no próximo step

```java
@Bean
@StepScope
JdbcBatchItemWriter<Product> productWriter(DataSource dataSource,
    @Value("#{jobExecutionContext['importId']}") String importId) {
  return new JdbcBatchItemWriterBuilder<Product>()
      .dataSource(dataSource)
      .sql("insert into product (id, name, import_id) values (:id, :name, :importId)")
      .itemSqlParameterSourceProvider(product -> new MapSqlParameterSource()
          .addValue("id", product.id())
          .addValue("name", product.name())
          .addValue("importId", importId))
      .build();
}
```

O `@StepScope` é obrigatório. Ele faz o Spring criar o objeto quando o step começa, e nesse momento o valor já existe.

### Ele sobrevive ao reinício

Fiz o segundo step falhar e reiniciei o job. O primeiro não rodou de novo, e o segundo recebeu o mesmo valor, `abc-123`. Com um campo em uma classe, um processo novo receberia `null`.

### O erro mais comum

Se o valor é gravado no contexto do **step**, o próximo recebe `null`. Não há erro. Testei as três formas:

| Onde foi gravado | O que o próximo step recebeu |
|---|---|
| contexto do job | `abc-123` |
| contexto do step | `null` |
| contexto do step, com o listener abaixo | `abc-123` |

```java
var promotion = new ExecutionContextPromotionListener();
promotion.setKeys(new String[] {"importId"});
```

Esse listener copia as chaves para o job quando o step termina bem. É útil quando a classe do step não deve conhecer o job, ou para um valor que um step de chunks calcula aos poucos.

### O que pode ser guardado

Um texto, um número e uma data funcionam. Um objeto seu precisa implementar `Serializable`:

```text
IllegalArgumentException: Value: [Meta[id=x]] must be serializable.
```

Mesmo assim, prefira valores simples. O objeto é salvo em um formato binário, e uma mudança na classe pode impedir um reinício antigo.

## Trade-offs

- **Guarde o endereço, não o conteúdo.** Salve o caminho do arquivo ou o `id`, nunca uma lista de itens. O contexto é gravado no banco muitas vezes.
- **Se o valor é conhecido antes do início, use um parâmetro do job.** Ele aparece no histórico e identifica a execução.
- **As chaves são globais no job.** Dois steps que usam `id` sobrescrevem um ao outro. Use nomes completos, como `importId`.
- **Não salve uma senha.** A tabela do contexto pode ser lida por qualquer pessoa com acesso ao banco.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 10, "Controlling execution", sections 10.3-10.5, "Sharing data between steps" / "Externalizing flow definitions" / "Stopping a job execution", p. 287-304 — doc
- [Spring Batch Reference — Passing Data to Future Steps (`ExecutionContext`, `ExecutionContextPromotionListener`)](https://docs.spring.io/spring-batch/reference/common-patterns.html) — doc
- [Spring Batch Reference — Late Binding of Job and Step Attributes (`@StepScope`, `#{jobExecutionContext[...]}`)](https://docs.spring.io/spring-batch/reference/step/late-binding.html) — doc
- [Spring Batch Reference — Controlling Step Flow (externalizing flows, `FlowStep`/`JobStep`, `end`/`fail`/`stop`)](https://docs.spring.io/spring-batch/reference/step/controlling-flow.html) — doc
- [Spring Batch API — `ExecutionContextPromotionListener` (`org.springframework.batch.core.listener`)](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/core/listener/ExecutionContextPromotionListener.html) — doc
- [Spring Batch 6.0 Migration Guide (XML namespace deprecation; `ExecutionContext` → `org.springframework.batch.infrastructure.item`)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
