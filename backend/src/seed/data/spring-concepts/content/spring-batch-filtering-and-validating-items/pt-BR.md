---
version: 1.1
updatedAt: 2026-12-24
title: "Spring Batch: Filtrando e Validando Itens"
summary: A diferença entre filtrar e pular um item, como validar com o Bean Validation no Spring Batch e três erros que deixam dados errados passarem.
---
## Objective

Nem todo item lido deve ser gravado. Alguns não são necessários, outros estão errados. O Spring Batch trata os dois casos de formas diferentes: ele **filtra** os primeiros e **pula** os segundos. Esta lição mostra como fazer cada um e três erros que deixam dados errados passarem ou sumirem.

## Use Cases

- Ignorar produtos que já foram importados.
- Recusar um preço negativo e registrar que isso aconteceu.
- Parar o job quando há itens errados demais.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### Filtrar: devolva `null`

```java
ItemProcessor<Product, Product> onlyNew =
    product -> alreadyImported(product) ? null : product;
```

O item não vai para o writer, e mais nada acontece. É o caminho normal para algo que está certo, mas não é necessário.

### Pular: lance uma exceção

Um item errado precisa dar erro. A forma mais simples é usar as anotações do Bean Validation:

```java
public record Product(String id, @NotNull @Positive BigDecimal price) {}

@Bean
BeanValidatingItemProcessor<Product> validateProduct() {
  return new BeanValidatingItemProcessor<>();
}
```

Por padrão, o primeiro item inválido faz o step falhar. Para aceitar alguns, defina um limite:

```java
new StepBuilder("import", jobRepository)
    .<Product, Product>chunk(100)
    .transactionManager(transactionManager)
    .reader(reader)
    .processor(validateProduct)
    .writer(writer)
    .faultTolerant()
    .skip(ValidationException.class)
    .skipLimit(50)
    .build();
```

### Compare os dois

Testei com 3 produtos: um válido, um com preço negativo e um sem preço.

| Configuração | Status | Contado como |
|---|---|---|
| padrão | `FAILED` | nada |
| com `skip(ValidationException.class)` | `COMPLETED` | 2 pulados, 1 gravado |
| com `setFilter(true)` | `COMPLETED` | 2 filtrados, 1 gravado |

Prefira o `skip` para dados errados. Ele tem um limite e chama o `SkipListener`, onde você registra o item. Com `setFilter(true)`, 100% do arquivo pode estar errado, e o job termina com sucesso.

### Três erros

- **O `@Min(0)` aceita `null`.** Testei: o produto sem preço foi gravado. Quase todas as anotações ignoram `null`. Acrescente `@NotNull`.
- **Criar o processor com `new`, fora de um bean, falha.** O erro é `NullPointerException: ... "this.validator" is null`. Declare um `@Bean` ou chame `afterPropertiesSet()`.
- **Dependência ausente.** Você precisa do `spring-boot-starter-validation`.

### Várias regras em sequência

```java
new CompositeItemProcessor<Product, StoreProduct>(List.of(validateProduct, onlyNew, toStoreProduct));
```

Cada processor recebe o resultado do anterior. Se um devolve `null`, os próximos não são chamados. Coloque primeiro o que é barato e remove mais itens.

## Trade-offs

- **`COMPLETED` não quer dizer que tudo foi gravado.** Compare os números: lidos = gravados + filtrados + pulados. Crie um alerta para quando os pulados subirem.
- **O writer pode receber um chunk vazio.** Quando todos os itens são filtrados, ele é chamado com zero itens. Uma consulta com `in ()` falharia.
- **Uma consulta por item é lenta.** Para ignorar linhas existentes, o `on conflict do nothing` faz o mesmo no banco (veja `spring-batch-database-item-writers`).
- **A validação do item não substitui as restrições da tabela.** Outros programas gravam no mesmo banco.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 7, "Processing data", sections 7.3-7.4, "Filtering and validating items" / "Chaining item processors", p. 208-221 — doc
- [Spring Batch Reference — Item processing (filtering & validating input)](https://docs.spring.io/spring-batch/reference/processor.html) — doc
- [ValidatingItemProcessor — Spring Batch 6.0.x Javadoc (filter flag, infrastructure package)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/validator/ValidatingItemProcessor.html) — doc
- [BeanValidatingItemProcessor — Spring Batch 6.0.x Javadoc (JSR-303 / Jakarta Bean Validation)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/validator/BeanValidatingItemProcessor.html) — doc
- [Spring Batch 6.0 Migration Guide — package relocation & XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
