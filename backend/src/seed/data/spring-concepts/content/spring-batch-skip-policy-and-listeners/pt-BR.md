---
version: 1.1
updatedAt: 2026-12-24
title: "Spring Batch Pulando em Vez de Falhar: SkipPolicy e SkipListener"
summary: Quanto custa um item pulado em cada fase de um step do Spring Batch e como registrá-lo em outra transação, porque no PostgreSQL um listener na mesma transação faz o job falhar.
---
## Objective

Uma linha ruim não deveria parar uma importação de um milhão. O Spring Batch pode pulá-la e continuar. Esta lição mostra o que acontece em cada fase, como registrar o que foi pulado e um erro nesse registro que **faz o job falhar no PostgreSQL**, justamente quando ele deveria ajudar.

## Use Cases

- Importar um arquivo que tem algumas linhas inválidas.
- Guardar os itens pulados em uma tabela, para alguém corrigir.
- Parar quando há erros demais.

## Deep Dive

Testei tudo com Spring Batch 6.1 e PostgreSQL 17. A configuração básica, com `skip` e `skipLimit`, está em `spring-batch-fault-tolerant-step-configuration`.

### O custo depende da fase

| Onde falhou | O que o Spring Batch faz |
|---|---|
| no reader | vai para o próximo item |
| no processor | vai para o próximo item |
| no writer | desfaz o chunk e grava os itens **um por um**, cada um em sua transação |

O writer recebe o chunk inteiro, e um erro não diz qual item é ruim. Testei 20 itens em chunks de 10, com um repetido. O writer foi chamado 12 vezes, em vez de 2, e 19 itens foram gravados.

Com chunks de 1.000, cada item ruim no writer custa mais 1.000 transações. Valide antes, no processor.

### Registre o que foi pulado, em outra transação

```java
@Component
class SkippedItems implements SkipListener<Product, Product> {

  private final JdbcTemplate jdbc;
  private final TransactionTemplate newTransaction;

  SkippedItems(JdbcTemplate jdbc, PlatformTransactionManager transactionManager) {
    this.jdbc = jdbc;
    this.newTransaction = new TransactionTemplate(transactionManager);
    this.newTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
  }

  @Override
  public void onSkipInRead(Throwable t) { save("read", null, t); }

  @Override
  public void onSkipInProcess(Product item, Throwable t) { save("process", item.id(), t); }

  @Override
  public void onSkipInWrite(Product item, Throwable t) { save("write", item.id(), t); }

  private void save(String phase, String id, Throwable t) {
    newTransaction.executeWithoutResult(status -> jdbc.update(
        "insert into skipped_item (phase, product_id, reason) values (?, ?, ?)",
        phase, id, t.getMessage()));
  }
}
```

Registre-o com `.skipListener(skippedItems)`. O detalhe que importa é o `REQUIRES_NEW`. Testei sem ele:

| Onde falhou | Sem `REQUIRES_NEW` | Com ele |
|---|---|---|
| writer | **o job falha**, e nada é registrado | registrado |
| reader, e depois o chunk falha | o registro some | registrado |

No primeiro caso, o PostgreSQL não aceita mais nenhum comando em uma transação que teve erro. O `insert` do listener é recusado, e esse segundo erro para o step.

Há um efeito colateral: depois de um reinício, o mesmo item pode ser registrado duas vezes, porque o chunk é lido de novo. Use uma chave como arquivo e linha, com `on conflict do nothing`.

### O limite vale para cada execução

Testei um arquivo com 4 linhas ruins e `skipLimit(2)`. A primeira execução falhou na terceira linha ruim. O reinício começou do zero de novo e aceitou mais 2. Se o total importa, conte na tabela de itens pulados.

### A sua própria regra

```java
SkipPolicy policy = (error, count) -> {
  if (!(error instanceof FlatFileParseException)) {
    return false;
  }
  if (count >= 100) {
    throw new SkipLimitExceededException(100, error);
  }
  return true;
};
```

Use com `.skipPolicy(policy)`. Ela substitui o `skip` e o `skipLimit`.

**Nunca use `AlwaysSkipItemSkipPolicy` com uma conexão.** Testei um reader que sempre falha, como se o banco tivesse caído. O Spring Batch pulou o erro e tentou de novo, sem fim. Interrompi o teste depois de 5.000 tentativas. Pule só erros do item, como `FlatFileParseException`.

## Trade-offs

- **O `COMPLETED` pode esconder uma perda.** Envie um alerta quando a quantidade de itens pulados passar do normal.
- **Um limite baixo é uma proteção.** Se metade do arquivo está errada, provavelmente o formato mudou, e o certo é parar.
- **Guarde a linha original.** O `FlatFileParseException` tem `getInput()` e `getLineNumber()`. Com eles, alguém consegue corrigir e enviar de novo.
- **Pular não é filtrar.** Um item correto, mas desnecessário, deve devolver `null` no processor (veja `spring-batch-filtering-and-validating-items`).

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 8, "Implementing bulletproof jobs", sections 8.1-8.2, "What is a bulletproof job?" / "Skipping instead of failing", p. 223-234 — doc
- [Spring Batch API — SkipPolicy (org.springframework.batch.core.step.skip)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/step/skip/SkipPolicy.html) — doc
- [Spring Batch API — SkipListener (org.springframework.batch.core.listener)](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/listener/SkipListener.html) — doc
- [Spring Batch Reference — Configuring Skip Logic](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/configuring-skip.html) — doc
- [Spring Batch 6.0 Migration Guide (package relocations)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
