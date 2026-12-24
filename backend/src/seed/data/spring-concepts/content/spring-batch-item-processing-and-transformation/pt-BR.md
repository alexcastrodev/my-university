---
version: 1.1
updatedAt: 2026-12-24
title: "Processamento e Transformação de Itens: o Contrato ItemProcessor"
summary: Como transformar itens com um ItemProcessor, por que mudar o objeto recebido pode corromper dados quando o writer falha e como processar chamadas lentas em paralelo.
---
## Objective

Um processor recebe um item e devolve outro, transformado. Parece simples, mas o Spring Batch pode chamá-lo **mais de uma vez para o mesmo item.** Esta lição mostra como isso pode corromper preços sem nenhum erro e como deixar um processor lento 15 vezes mais rápido.

## Use Cases

- Converter os dados de um parceiro para o formato da sua aplicação.
- Completar cada item com informações de uma API.
- Descobrir por que um step leva horas.

## Deep Dive

Testei tudo com Spring Batch 6.1 e PostgreSQL 17.

### Um processor é uma função

```java
ItemProcessor<PartnerProduct, Product> processor =
    partner -> new Product(partner.code(), partner.unitPrice());
```

Os dois tipos podem ser diferentes. O writer recebe o segundo.

### Devolva um objeto novo, não mude o que você recebeu

Este processor dobra o preço no próprio item:

```java
ItemProcessor<Product, Product> wrong = product -> {
  product.setPrice(product.getPrice() * 2);
  return product;
};
```

Rodei com 5 itens que custam 100, o `skip` ligado e um erro no writer para o item 3:

| Item | Esperado | Gravado |
|---|---|---|
| 1, 2, 4 e 5 | 200 | **400** |
| 3 | pulado | pulado |

O job terminou como `COMPLETED`. Quando o writer falha, o Spring Batch processa os itens do chunk de novo, um por um, para descobrir qual é o ruim. Como o objeto era o mesmo, o preço dobrou duas vezes.

Um retry no processor tem o mesmo efeito: se ele falha depois de mudar o item, a segunda tentativa parte do valor já mudado.

Com um objeto novo, o resultado não depende do número de chamadas:

```java
record Product(int id, int price) {}

ItemProcessor<Product, Product> right =
    product -> new Product(product.id(), product.price() * 2);
```

Um record ajuda, porque não tem um `setPrice` para chamar por engano.

### Uma consulta por item é cara

Precisei do código da loja para 20.000 produtos:

| Onde | Consultas | Tempo |
|---|---|---|
| no processor, uma por item | 20.000 | 3,7 s |
| no writer, uma por chunk de 500 | 40 | 0,1 s |

O processor vê um item por vez. O writer vê o chunk inteiro e pode usar `where id in (:ids)`. Melhor ainda, quando possível, é um `join` na consulta do reader.

### Chamadas lentas: processe em paralelo

Quando o processor espera uma API, use várias threads:

```java
var executor = new SimpleAsyncTaskExecutor("process-");
executor.setVirtualThreads(true);
executor.setConcurrencyLimit(20);

new StepBuilder("enrich", jobRepository)
    .<Product, Product>chunk(50)
    .transactionManager(transactionManager)
    .reader(reader)
    .processor(callPartner)
    .writer(writer)
    .taskExecutor(executor)
    .build();
```

Com 200 itens e chamadas de 50 ms:

| | Tempo |
|---|---|
| uma thread | 11,3 s |
| 20 virtual threads | 0,7 s |

Os itens chegaram ao writer na ordem original, e nenhum foi repetido. Só o processor roda em paralelo.

## Trade-offs

- **Em paralelo, o processor roda em outra thread.** Ele não participa da transação do chunk e não pode guardar valores em campos.
- **O limite protege o outro lado.** 20 chamadas simultâneas já podem ser demais para a API de um parceiro.
- **O processor pode ser repetido.** Não envie um e-mail nem cobre um cartão nele. Deixe isso para o writer (veja `spring-batch-advanced-item-writers`).
- **Se o processor não faz nada, não escreva um.** Ele é opcional.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 7, "Processing data", sections 7.1-7.2, "Processing items" / "Transforming items", p. 194-208 — doc
- [Spring Batch Reference — Item processing (`ItemProcessor`)](https://docs.spring.io/spring-batch/reference/processor.html) — doc
- [Spring Batch 6.0.4 API — `org.springframework.batch.infrastructure.item.ItemProcessor`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/ItemProcessor.html) — doc
- [Spring Batch 6.0 Migration Guide (`infrastructure` package relocation; `batch:` XML deprecated)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
