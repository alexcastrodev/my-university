---
version: 1.1
updatedAt: 2026-12-24
title: Item Writers de Banco de Dados no Spring Batch
summary: Como gravar muitas linhas no banco com JdbcBatchItemWriter e JpaItemWriter, com tempos medidos, por que o writer JPA padrão é cerca de 50 vezes mais lento e como corrigir.
---
## Objective

O writer recebe um chunk inteiro, e isso permite mandar todas as linhas juntas para o banco. Esta lição compara as opções com tempos medidos. A diferença entre a mais rápida e a mais lenta foi de **cerca de 50 vezes**, com as mesmas 20.000 linhas.

## Use Cases

- Importar muitas linhas rapidamente.
- Rodar a mesma importação de novo sem duplicar dados.
- Descobrir por que um job com JPA é tão lento.

## Deep Dive

Testei tudo com Spring Batch 6.1, Spring Boot 4.2 e PostgreSQL 17, tudo na mesma máquina.

### O writer recomendado

```java
@Bean
JdbcBatchItemWriter<Product> productWriter(DataSource dataSource) {
  return new JdbcBatchItemWriterBuilder<Product>()
      .dataSource(dataSource)
      .sql("""
          insert into product (id, name, price) values (:id, :name, :price)
          on conflict (id) do update set name = excluded.name, price = excluded.price
          """)
      .beanMapped()
      .build();
}
```

O `beanMapped()` pega os valores de `:id`, `:name` e `:price` do item. Funciona com classes e com records.

O `on conflict ... do update` insere ou atualiza. Com isso, rodar o mesmo arquivo de novo não dá erro e não duplica nada.

### Quanto tempo cada um leva

20.000 linhas novas, em chunks de 1.000:

| Writer | Tempo |
|---|---|
| `JdbcBatchItemWriter` | 0,2 s |
| `JpaItemWriter`, com `usePersist` **e** `batch_size` | 0,2 s |
| `jdbcTemplate.update`, uma por vez | 3,8 s |
| `JpaItemWriter`, com `usePersist` | 4,1 s |
| `JpaItemWriter`, no padrão | **9,2 s** |

Com o banco em outra máquina, a diferença cresce, porque cada comando espera a rede.

### Por que o JPA padrão é lento

Há dois motivos:

1. **Ele faz um `select` antes de cada `insert`.** Por padrão ele usa `merge`, que precisa saber se a linha existe. Contei 20.000 consultas.
2. **O Hibernate manda um comando por vez.** O agrupamento vem desligado.

Para resolver os dois, com linhas **novas**:

```java
new JpaItemWriterBuilder<Product>()
    .entityManagerFactory(entityManagerFactory)
    .usePersist(true)
    .build();
```

```properties
spring.jpa.properties.hibernate.jdbc.batch_size=1000
```

Se o `id` é gerado pelo banco com `GenerationType.IDENTITY`, o Hibernate não agrupa os inserts, mesmo com essa propriedade. Use uma sequence.

### Linhas que não mudam nada

O `JdbcBatchItemWriter` verifica se cada comando mudou uma linha. Se não mudou, dá erro:

```text
EmptyResultDataAccessException: Item 0 of 3 did not update any rows
```

Isso é útil em um `update`: avisa que o `id` não existe. Mas atrapalha com `on conflict do nothing`, em que não mudar nada é o correto. Nesse caso, use `.assertUpdates(false)`.

### Ainda mais rápido no PostgreSQL

Acrescente `?reWriteBatchedInserts=true` ao endereço do banco. O driver junta vários inserts em um só. No meu teste, o tempo caiu de 0,2 para 0,1 segundo.

Há uma mudança de comportamento. Se o mesmo `id` aparece duas vezes no chunk, o `do update` falha com `cannot affect row a second time`. Sem a opção, o último vence. Remova os repetidos antes de ligar.

## Trade-offs

- **Para importar, prefira JDBC.** O JPA faz sentido quando a entidade tem regras ou relações que você não quer repetir em SQL.
- **O `on conflict` esconde dados repetidos.** Se um `id` repetido é um erro no seu caso, deixe o `insert` simples e deixe falhar.
- **O erro não diz qual item falhou.** Com `skip`, o Spring Batch tenta os itens um por um para descobrir. Isso é lento quando há muitos erros.
- **Um chunk grande nem sempre é melhor.** Acima de algumas centenas, o ganho é pequeno, e um erro desfaz mais trabalho. Meça com os seus dados.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 6, "Writing data", section 6.3, "Writing to databases", p. 179-183 — doc
- [Spring Batch Reference — Database ItemReaders and ItemWriters](https://docs.spring.io/spring-batch/reference/readers-and-writers/database.html) — doc
- [Spring Batch 6.0 API — JdbcBatchItemWriter](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/item/database/JdbcBatchItemWriter.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
