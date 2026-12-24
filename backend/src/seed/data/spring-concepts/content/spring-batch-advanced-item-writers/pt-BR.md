---
version: 1.1
updatedAt: 2026-12-24
title: Item Writers Avançados e Compostos no Spring Batch
summary: Como mandar itens para vários destinos com CompositeItemWriter e ClassifierCompositeItemWriter, e por que a ordem dos writers decide se um e-mail é enviado duas vezes.
---
## Objective

Um step tem só um writer, mas o trabalho pode ter vários destinos: o banco e um arquivo, ou um arquivo diferente para cada tipo de item. Esta lição mostra como combinar writers. Mostra também por que enviar um e-mail dentro de um writer **manda a mesma mensagem duas vezes** quando algo falha.

## Use Cases

- Gravar no banco e em um arquivo no mesmo step.
- Mandar cada item para um destino diferente.
- Chamar um serviço que já existe para cada item.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### O seu próprio writer é uma função

```java
ItemWriter<Product> writer = chunk -> chunk.forEach(productService::save);
```

Isso substitui o `ItemWriterAdapter`, que recebe o nome do método como texto. Se o serviço tem um método que recebe uma lista, prefira-o: `chunk -> productService.saveAll(chunk.getItems())`.

### Todos os itens para vários destinos

```java
new CompositeItemWriter<>(List.of(databaseWriter, fileWriter));
```

Cada writer recebe o mesmo chunk, na ordem da lista. Se um falha, a transação do banco é desfeita, e o writer de arquivo descarta o que tinha na memória.

### Cada item para um destino

```java
@Bean
ClassifierCompositeItemWriter<Product> byStatus(
    FlatFileItemWriter<Product> activeFile, FlatFileItemWriter<Product> inactiveFile) {
  return new ClassifierCompositeItemWriterBuilder<Product>()
      .classifier(product -> product.active() ? activeFile : inactiveFile)
      .build();
}
```

O `ClassifierCompositeItemWriter` não abre os arquivos. Testei só com `.writer(byStatus)`, e o step falhou:

```text
WriterNotOpenException: Writer must be open before it can be written to
```

Registre cada arquivo no step:

```java
new StepBuilder("export", jobRepository)
    .<Product, Product>chunk(100)
    .transactionManager(transactionManager)
    .reader(reader)
    .writer(byStatus)
    .stream(activeFile)
    .stream(inactiveFile)
    .build();
```

Writers de banco não precisam disso. O `CompositeItemWriter` também não: ele abre os seus.

Se a função devolve `null` para algum item, o step falha com `NullPointerException`. Tenha um destino padrão.

### O que não pode ser desfeito

Um e-mail e uma chamada HTTP não participam da transação. Testei 9 itens em chunks de 3, com um erro no banco no segundo chunk, e depois o reinício:

| Ordem dos writers | Mensagens enviadas |
|---|---|
| e-mail, depois banco | **12: três clientes receberam duas vezes** |
| banco, depois e-mail | 9 |

**Coloque no fim o que não pode ser desfeito.** Isso reduz o problema, mas não o elimina: o commit ainda pode falhar depois do envio, ou o e-mail pode falhar no meio do chunk.

Para ter uma garantia, grave a mensagem em uma tabela, na mesma transação, e deixe outro processo enviar. Essa é a lição `outbox-pattern`, em System Design.

## Trade-offs

- **Dois steps podem ser melhores do que um composite.** Se o segundo destino falha muito, separe-o. Assim o reinício não repete o primeiro.
- **Um destino lento segura a transação.** Enquanto o writer espera uma chamada HTTP, o banco mantém as travas do chunk.
- **Há writers prontos para Kafka, JMS, MongoDB e e-mail.** Eles resolvem o envio, mas não a repetição.
- **Quem recebe a mensagem precisa aceitar repetição.** Mande um identificador fixo em cada mensagem, para o outro lado poder ignorar a segunda.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 6, "Writing data", sections 6.4-6.9, "Adapting existing services for reuse" … "Advanced writing techniques", p. 183-192 — doc
- [Spring Batch Reference — Creating Custom ItemReaders and ItemWriters](https://docs.spring.io/spring-batch/reference/readers-and-writers/custom.html) — doc
- [Spring Batch 6.0 API — ClassifierCompositeItemWriter (org.springframework.batch.infrastructure.item.support)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/support/ClassifierCompositeItemWriter.html) — doc
- [Spring Batch 6.0 API — CompositeItemWriter (org.springframework.batch.infrastructure.item.support)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/support/CompositeItemWriter.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
