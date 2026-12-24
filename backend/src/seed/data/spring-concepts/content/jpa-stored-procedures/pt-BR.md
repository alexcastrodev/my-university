---
version: 1.2
updatedAt: 2026-12-24
summary: Como chamar funções e procedures do PostgreSQL a partir do Spring, quais jeitos falham e o objeto que fica com o valor antigo.
title: Chamando Stored Procedures a partir do JPA
---
## Objective

Há pelo menos cinco jeitos de chamar uma rotina do banco a partir do Spring. No PostgreSQL, dois deles **falharam** no meu teste. Esta lição mostra quais funcionam, a diferença entre função e procedure, e uma armadilha com objetos já carregados.

## Use Cases

- Chamar uma rotina que já existe no banco.
- Escolher entre função e procedure no PostgreSQL.
- Entender o erro `is a procedure ... use CALL`.

## Deep Dive

Rodei tudo com Spring Boot 4.2, Hibernate 7.4 e PostgreSQL 17.

### Função ou procedure?

```sql
create procedure raise_price(category_name text, percent int, inout changed int)
language plpgsql as $$
begin
  update product set price = price * (100 + percent) / 100
  where category = category_name;
  get diagnostics changed = row_count;
end $$;

create function category_total(category_name text) returns bigint
language sql stable
as 'select sum(price) from product where category = category_name';
```

| | Função | Procedure |
|---|---|---|
| Chamada com | `select` | `call` |
| Usada dentro de uma consulta | sim | não |
| Pode fazer `commit` | não | sim, fora de uma transação |

Para calcular e devolver, use uma função. Também é a mais simples de chamar.

### O jeito mais simples

```java
interface ProductRepository extends JpaRepository<Product, Long> {

    @NativeQuery("select category_total(:category)")
    Long total(String category);

    @NativeQuery("call raise_price(:category, :percent, 0)")
    Integer raisePrice(String category, int percent);
}
```

Os dois funcionaram. O segundo devolve o valor do parâmetro `inout`, o número de linhas alteradas. Como ele escreve, chame dentro de um método `@Transactional`.

### O que funcionou, e o que não

| Jeito | No PostgreSQL |
|---|---|
| `@NativeQuery` com `select` ou `call` | funciona |
| `JdbcTemplate` ou `JdbcClient` com `call` | funciona |
| `createStoredProcedureQuery` do JPA | funciona |
| `@Procedure` do Spring Data | `syntax error at or near "=>"` |
| `SimpleJdbcCall` | `raise(...) is a procedure. To call a procedure, use CALL` |

O último funciona com um ajuste no endereço do banco, que diz ao driver para usar `call`:

```ini
spring.datasource.url=jdbc:postgresql://localhost/app?escapeSyntaxCallMode=callIfNoReturn
```

Esses resultados são destas versões. Em outro banco, o `@Procedure` pode ser a melhor opção.

### O jeito do JPA

```java
StoredProcedureQuery call = em.createStoredProcedureQuery("raise_price")
    .registerStoredProcedureParameter(1, String.class, ParameterMode.IN)
    .registerStoredProcedureParameter(2, Integer.class, ParameterMode.IN)
    .registerStoredProcedureParameter(3, Integer.class, ParameterMode.INOUT)
    .setParameter(1, "books").setParameter(2, 10).setParameter(3, 0);
call.execute();
Integer changed = (Integer) call.getOutputParameterValue(3);
```

É longo, mas não depende da sintaxe de cada banco. É bom para quem precisa suportar vários.

### O objeto não muda

Carreguei um produto com preço 46, chamei a procedure e olhei:

| | Preço |
|---|---|
| No banco | 69 |
| No objeto | **46** |

O Hibernate não sabe o que aconteceu lá dentro. Se você muda esse objeto depois, o preço antigo volta para o banco. Chame `em.refresh(product)`, ou faça isso em uma transação sem carregar nada antes.

### `commit` dentro da procedure

Serve para limpezas em lotes. Mas, chamada de um método `@Transactional`, dá erro:

```text
ERROR: invalid transaction termination
```

Funcionou com o `JdbcTemplate`, fora de qualquer transação.

### Vale a pena escrever novas?

| Bons motivos | Maus motivos |
|---|---|
| Muitas linhas que não precisam viajar até a aplicação | "é sempre mais rápido" |
| Vários sistemas usam a mesma regra | esconder regras de negócio |
| Já existe e funciona | evitar um deploy |

Um único `update` com um `where` resolve a maioria dos casos sem uma procedure.

## Trade-offs

- **Versione como código,** com Flyway ou Liquibase. Uma rotina criada à mão em produção se perde no próximo ambiente.
- **Teste com o banco real,** usando Testcontainers. O H2 não executa PL/pgSQL.
- **São mais difíceis de depurar,** e a CPU do banco é mais difícil de aumentar que a da aplicação.

## Documentation Links

- [Jakarta Persistence API — StoredProcedureQuery](https://jakarta.ee/specifications/persistence/3.2/apidocs/jakarta.persistence/jakarta/persistence/StoredProcedureQuery.html) — doc
- [Jakarta Persistence API — NamedStoredProcedureQuery](https://jakarta.ee/specifications/persistence/3.2/apidocs/jakarta.persistence/jakarta/persistence/NamedStoredProcedureQuery.html) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
