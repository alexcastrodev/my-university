---
version: 1.1
updatedAt: 2026-12-24
title: "ItemReaders Customizados e de Serviço no Spring Batch"
summary: Como escrever um reader do Spring Batch para uma API paginada que continua de onde parou, e por que um reader sobre uma lista não lê nada na segunda execução sem @StepScope.
---
## Objective

Às vezes os dados vêm de uma API ou de um serviço que já existe, e não há um reader pronto. Esta lição mostra como escrever um que continua de onde parou. Mostra também por que um reader sobre uma lista funciona no primeiro dia e não lê **nada** no segundo.

## Use Cases

- Importar dados da API paginada de um parceiro.
- Reutilizar uma consulta que um serviço já faz.
- Continuar depois de um erro, sem pedir tudo de novo.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### O contrato

O `read()` devolve um item por chamada e `null` quando não há mais. Isso é tudo de que um reader precisa.

### Uma lista curta: `ListItemReader`

```java
@Bean
@StepScope
ListItemReader<Product> productReader(ProductService service) {
  return new ListItemReader<>(service.findPending());
}
```

**O `@StepScope` é obrigatório aqui.** Um reader é um bean comum, e a lista dele acaba depois da primeira execução. Sem o escopo, em uma aplicação que fica rodando:

| Execução | Itens lidos | Status |
|---|---|---|
| primeira | 2 | `COMPLETED` |
| segunda | **0** | `COMPLETED` |

O mesmo acontece com o `ItemReaderAdapter` sobre um objeto que guarda a lista, como no livro de 2012. Com o `@StepScope`, a lista é carregada de novo a cada execução.

### Uma API em páginas, com reinício

O `AbstractItemCountingItemStreamItemReader` já conta os itens e salva a posição. Você só escreve como ler:

```java
class PartnerReader extends AbstractItemCountingItemStreamItemReader<Product> {

  private final PartnerApi api;
  private int page;
  private Iterator<Product> items = Collections.emptyIterator();

  PartnerReader(PartnerApi api) {
    this.api = api;
    setName("partnerReader");
  }

  @Override
  protected Product doRead() {
    if (!items.hasNext()) {
      items = api.page(page++).iterator();
    }
    return items.hasNext() ? items.next() : null;
  }

  @Override
  protected void doOpen() {
    page = 0;
    items = Collections.emptyIterator();
  }

  @Override
  protected void doClose() {}
}
```

Testei com 50 itens, chunks de 8 e um erro no meio:

| Execução | Itens gravados no total |
|---|---|
| primeira, com o erro | 24 |
| reinício | 50, sem repetir nenhum |
| uma execução nova | 50 de novo, desde o início |

- **O `setName`** é necessário: é a chave com que a posição é salva.
- **O `doOpen`** precisa voltar ao início. Sem isso, a segunda execução continuaria da última página.

### Deixando o reinício mais rápido

Por padrão, o reinício lê e descarta os itens até chegar à posição. No meu teste, ele pediu todas as páginas de novo. Se a API permite pedir uma certa página, escreva o `jumpToItem(int index)` e vá direto a ela.

### Mensagens de uma fila

O `JmsItemReader` lê até a fila ficar vazia. Para um fluxo contínuo, um `@JmsListener` é mais simples. Use um job só quando você quer processar tudo em um certo horário.

## Trade-offs

- **A ordem precisa ser a mesma no reinício.** A posição é um número. Se a API devolve os itens em outra ordem, alguns se perdem e outros se repetem. Peça uma ordenação por um campo fixo.
- **O `ListItemReader` carrega tudo na memória e não reinicia do meio.** Use só para listas pequenas.
- **Defina um tempo limite no cliente HTTP.** Sem ele, uma API que não responde deixa o job preso.
- **Procure antes um reader pronto.** Há readers para arquivos, JSON, XML, JDBC, JPA, MongoDB, Kafka e Redis.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 5, "Reading data", sections 5.6-5.8, "Services as input" / "Reading from JMS" / "Implementing custom readers", p. 151-156 — doc
- [Spring Batch Reference — Creating Custom ItemReaders and ItemWriters](https://docs.spring.io/spring-batch/reference/readers-and-writers/custom.html) — doc
- [Spring Batch 6.0 API — ItemReaderAdapter (org.springframework.batch.infrastructure.item.adapter)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/adapter/ItemReaderAdapter.html) — doc
- [Spring Batch 6.0 API — JmsItemReader (org.springframework.batch.infrastructure.item.jms)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/jms/JmsItemReader.html) — doc
