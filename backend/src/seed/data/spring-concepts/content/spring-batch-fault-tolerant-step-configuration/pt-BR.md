---
version: 1.1
updatedAt: 2026-12-24
title: Steps Tolerantes a Falhas no Spring Batch: Skip, Retry e Atributos de Transação
summary: Como pular itens ruins e tentar de novo erros temporários no Spring Batch 6, por que o retry agora acontece na mesma transação e o que fazer para ele funcionar depois de um deadlock.
---
## Objective

Por padrão, um item ruim faz o step inteiro falhar. Esta lição mostra como pular uma quantidade limitada de itens ruins e como tentar de novo depois de um erro temporário, como um deadlock. Mostra também um caso em que o retry do Spring Batch 6 nunca funciona.

## Use Cases

- Importar um arquivo com algumas linhas ruins, sem perder as milhares de linhas boas.
- Tentar de novo quando outro processo causa um deadlock.
- Parar o step quando há erros demais, porque provavelmente o arquivo está errado.

## Deep Dive

Testei tudo com Spring Batch 6.1, Spring Boot 4.2 e PostgreSQL 17.

### Skip e retry

```java
@Bean
Step readWrite(JobRepository jobRepository, PlatformTransactionManager transactionManager,
    ItemReader<Product> reader, ProductWriter writer) {
  return new StepBuilder("readWrite", jobRepository)
      .<Product, Product>chunk(100)
      .transactionManager(transactionManager)
      .reader(reader)
      .writer(writer)
      .faultTolerant()
      .skip(FlatFileParseException.class)
      .skipLimit(20)
      .retryPolicy(RetryPolicy.builder()
          .maxRetries(3)
          .delay(Duration.ofMillis(200))
          .includes(PessimisticLockingFailureException.class)
          .build())
      .build();
}
```

- **`skip`** ignora o item. Acima do `skipLimit`, o step falha. Com limite 5 e 6 itens ruins, o resultado foi `FAILED`.
- **`retryPolicy`** tenta de novo. O `RetryPolicy` fica em `org.springframework.core.retry`, do Spring Framework.

Testei este step com 250 linhas, 3 delas ruins, e um deadlock real. Ele terminou com 247 linhas no banco.

```mermaid
flowchart TD
    I["Um item falha"] --> R{"Pode tentar de novo?"}
    R -->|sim, ainda há tentativas| I
    R -->|não| S{"Pode pular?"}
    S -->|sim, abaixo do limite| Sk["pula o item"]
    S -->|não| F["o step falha"]
```

### Passe sempre o `transactionManager`

Na API atual, o `.transactionManager(...)` é opcional. Sem ele, **o banco não é desfeito.** Testei 300 itens em chunks de 100, com um erro no item 157:

| Step | Linhas no banco |
|---|---|
| com `.transactionManager(...)` | 100 (o primeiro chunk) |
| sem ele | 156 |

No segundo caso, um reinício lê de novo o item 101 e encontra linhas que já existem. Não há aviso nenhum. O mesmo acontece com `.tasklet(...)`.

### O retry acontece na mesma transação

Esta é a maior mudança da versão 6. O step antigo desfazia tudo e tentava em uma transação nova. O atual tenta de novo **dentro da mesma transação.**

No PostgreSQL, depois de um erro em um comando, a transação não aceita nenhum outro comando. Por isso, o retry falha até acabarem as tentativas. Com um deadlock real:

| Step | Resultado |
|---|---|
| antigo, `chunk(5, transactionManager)` | `COMPLETED` |
| atual, `chunk(5)` | `FAILED` depois de 4 tentativas |
| atual, writer com `NESTED` | `COMPLETED` |

O `NESTED` cria um savepoint: um ponto dentro da transação para o qual o banco consegue voltar. O retry parte dali:

```java
@Component
class ProductWriter implements ItemWriter<Product> {

  private final JdbcTemplate jdbc;

  ProductWriter(JdbcTemplate jdbc) { this.jdbc = jdbc; }

  @Override
  @Transactional(propagation = Propagation.NESTED)
  public void write(Chunk<? extends Product> chunk) {
    jdbc.batchUpdate("insert into product (id, name, price) values (?, ?, ?)",
        chunk.getItems(), 100, (ps, p) -> {
          ps.setString(1, p.id());
          ps.setString(2, p.name());
          ps.setBigDecimal(3, p.price());
        });
  }
}
```

Isso funciona com o `JdbcTransactionManager`, que usei no teste. O MySQL (InnoDB) desfaz a transação **inteira** em um deadlock, e o savepoint se perde. Nesse caso, deixe o step falhar e reinicie o job.

O retry de uma chamada a um serviço externo, que não usa a transação, funciona sem o `NESTED`.

### Da API antiga para a atual

O `chunk(100, transactionManager)` está depreciado desde a versão 6.0 e será removido.

| Step antigo | Step atual |
|---|---|
| `.chunk(100, tm)` | `.chunk(100).transactionManager(tm)` |
| `.skip(X)`, `.skipLimit(n)` | iguais |
| `.retry(X)`, `.retryLimit(3)`: 3 chamadas no total | os mesmos nomes, mas **4** chamadas: a primeira e 3 novas tentativas |
| nenhuma espera entre tentativas | espera **1 segundo** por padrão |
| `.noSkip(X)` | `.skipPolicy(...)` |
| `.noRollback(X)`, `.retryContextCache(...)` | não existem |

Para mudar a espera, use o `retryPolicy`, como no exemplo.

## Trade-offs

- **Pular é perder dados.** Registre cada item pulado com um `SkipListener`. Sem isso, ninguém sabe o que falta.
- **Um erro no writer custa mais do que um no reader.** O writer recebe o chunk inteiro, e o Spring Batch não sabe qual item falhou. Ele grava os itens um a um para descobrir. No meu teste, um item ruim em um chunk de 100 causou mais 100 chamadas ao writer, e o processor rodou de novo para os 100 itens.
- **O processor pode rodar mais de uma vez para o mesmo item.** Não envie um e-mail nem cobre um cartão dentro dele.
- **Não tente de novo um erro permanente.** Uma linha no formato errado continua errada na quarta tentativa.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", sections 3.2.4-3.2.5, p. 61-71 — doc
- [Spring Batch API — FaultTolerantStepBuilder (deprecated since 6.0)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/builder/FaultTolerantStepBuilder.html) — doc
- [Spring Batch API: ChunkOrientedStepBuilder](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/builder/ChunkOrientedStepBuilder.html)
- [Spring Batch API — LimitCheckingItemSkipPolicy](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/core/step/skip/LimitCheckingItemSkipPolicy.html) — doc
- [Spring Batch 6.0 release announcement](https://spring.io/blog/2025/08/20/spring-batch-6/) — doc
