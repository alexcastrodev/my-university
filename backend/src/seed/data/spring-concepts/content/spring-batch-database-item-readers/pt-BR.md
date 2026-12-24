---
version: 1.1
updatedAt: 2026-12-24
title: "Lendo de Bancos de Dados Relacionais: Item Readers JDBC e ORM"
summary: Como ler tabelas grandes com um cursor ou em páginas, por que o cursor precisa de fetchSize no PostgreSQL e duas configurações que pulam linhas enquanto o job termina como COMPLETED.
---
## Objective

Há duas formas de ler uma tabela grande: com um cursor, que é uma consulta aberta, ou em páginas, que são muitas consultas pequenas. As duas funcionam bem quando configuradas corretamente. Esta lição mostra três configurações que dão errado. Duas delas **pulam linhas, e o job ainda termina como `COMPLETED`.**

## Use Cases

- Processar milhões de linhas sem encher a memória.
- Processar as linhas pendentes e marcar cada uma como feita.
- Escolher entre JDBC e JPA para um job.

## Deep Dive

Testei tudo com Spring Batch 6.1 e PostgreSQL 17.

### Cursor: uma consulta aberta

```java
@Bean
JdbcCursorItemReader<Product> productReader(DataSource dataSource) {
  return new JdbcCursorItemReaderBuilder<Product>()
      .name("productReader")
      .dataSource(dataSource)
      .sql("select id, name, price from product where status = 'NEW' order by id")
      .rowMapper(new DataClassRowMapper<>(Product.class))
      .fetchSize(1000)
      .build();
}
```

**Não esqueça o `fetchSize`.** Li 1 milhão de linhas com 160 MB de memória:

| Reader | Resultado |
|---|---|
| cursor, sem `fetchSize` | `OutOfMemoryError`, com zero linhas processadas |
| cursor, com `fetchSize(1000)` | terminou em 2,8 segundos |
| páginas de 1.000 | terminou em 2,9 segundos |

Sem ele, o driver do PostgreSQL traz o resultado inteiro de uma vez.

### Páginas: muitas consultas pequenas

```java
@Bean
JdbcPagingItemReader<Product> productReader(DataSource dataSource) throws Exception {
  return new JdbcPagingItemReaderBuilder<Product>()
      .name("productReader")
      .dataSource(dataSource)
      .selectClause("id, name, price")
      .fromClause("product")
      .whereClause("status = 'NEW'")
      .sortKeys(Map.of("id", Order.ASCENDING))
      .rowMapper(new DataClassRowMapper<>(Product.class))
      .pageSize(1000)
      .build();
}
```

Cada página continua do último `id` lido: `where id > ? order by id limit 1000`. Nenhuma consulta fica aberta, e mais de uma thread pode usar o reader.

**A coluna de `sortKeys` precisa ser única.** Ordenei 1.000 linhas por uma coluna com só 3 valores diferentes, em páginas de 100. O job leu **300 linhas** e terminou como `COMPLETED`. A página seguinte procura valores maiores que o último e pula o resto dos iguais. Use a chave primária ou acrescente-a como segunda chave.

### JPA em páginas pula metade das linhas

Um job comum lê as linhas com status `NEW` e as muda para `DONE`. Testei com 1.000 linhas:

| Reader | Linhas processadas |
|---|---|
| `JdbcPagingItemReader` | 1.000 |
| `JdbcCursorItemReader` | 1.000 |
| `JpaCursorItemReader` | 1.000 |
| `JpaPagingItemReader` | **500** |

O `JpaPagingItemReader` usa `offset`: "pule 100 e traga 100". Mas as primeiras 100 não são mais `NEW` e saíram do resultado. A consulta então pula 100 linhas que ninguém leu.

Se o job muda o que o filtro usa, escolha qualquer um dos outros três.

### Qual escolher

| Situação | Reader |
|---|---|
| uma thread, consulta simples | `JdbcCursorItemReader` |
| várias threads, ou um step muito longo | `JdbcPagingItemReader` |
| você precisa da entidade JPA | `JpaCursorItemReader` |

## Trade-offs

- **Um cursor segura uma conexão durante o step inteiro.** Conte com ela no tamanho do pool. Uma consulta aberta por horas também dificulta a limpeza de linhas antigas no PostgreSQL.
- **O JDBC é mais simples para um job.** Com JPA, ler só o `id` e as colunas necessárias evita carregar relações.
- **Compare os totais no fim.** Conte as linhas do filtro antes de começar e compare com a quantidade lida. Isso encontra os dois erros desta lição.
- **Os readers do Hibernate não existem mais** na versão 6. O substituto é o `JpaCursorItemReader`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 5, "Reading data", sections 5.5-5.6, "Reading from relational databases" / "Using ORM item readers", p. 139-151 — doc
- [Spring Batch Reference — Database (Cursor-based and Paging `ItemReader` implementations)](https://docs.spring.io/spring-batch/reference/readers-and-writers/database.html) — doc
- [Spring Batch 6.0.4 API — `org.springframework.batch.infrastructure.item.database.JdbcCursorItemReader`](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/infrastructure/item/database/JdbcCursorItemReader.html) — doc
- [Spring Batch 6.0 Migration Guide (Hibernate item readers removed; `infrastructure` package relocation)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
