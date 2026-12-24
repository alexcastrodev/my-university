---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

There are at least five ways of calling a routine of the database from Spring. On PostgreSQL, two of them **failed** in my test. This lesson shows which ones work, the difference between a function and a procedure, and a trap with objects already loaded.

## Use Cases

- Call a routine that already exists in the database.
- Choose between a function and a procedure on PostgreSQL.
- Understand the error `is a procedure ... use CALL`.

## Deep Dive

I ran everything with Spring Boot 4.2, Hibernate 7.4 and PostgreSQL 17.

### Function or procedure?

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

| | Function | Procedure |
|---|---|---|
| Called with | `select` | `call` |
| Used inside a query | yes | no |
| Can do `commit` | no | yes, outside a transaction |

To calculate and return, use a function. It is also the simplest to call.

### The simplest way

```java
interface ProductRepository extends JpaRepository<Product, Long> {

    @NativeQuery("select category_total(:category)")
    Long total(String category);

    @NativeQuery("call raise_price(:category, :percent, 0)")
    Integer raisePrice(String category, int percent);
}
```

Both worked. The second returns the value of the `inout` parameter, the number of changed rows. As it writes, call it inside a `@Transactional` method.

### What worked, and what did not

| Way | On PostgreSQL |
|---|---|
| `@NativeQuery` with `select` or `call` | works |
| `JdbcTemplate` or `JdbcClient` with `call` | works |
| `createStoredProcedureQuery` of JPA | works |
| `@Procedure` of Spring Data | `syntax error at or near "=>"` |
| `SimpleJdbcCall` | `raise(...) is a procedure. To call a procedure, use CALL` |

The last one works with an adjustment in the address of the database, which tells the driver to use `call`:

```ini
spring.datasource.url=jdbc:postgresql://localhost/app?escapeSyntaxCallMode=callIfNoReturn
```

These results are from these versions. In another database, `@Procedure` may be the best option.

### The JPA way

```java
StoredProcedureQuery call = em.createStoredProcedureQuery("raise_price")
    .registerStoredProcedureParameter(1, String.class, ParameterMode.IN)
    .registerStoredProcedureParameter(2, Integer.class, ParameterMode.IN)
    .registerStoredProcedureParameter(3, Integer.class, ParameterMode.INOUT)
    .setParameter(1, "books").setParameter(2, 10).setParameter(3, 0);
call.execute();
Integer changed = (Integer) call.getOutputParameterValue(3);
```

It is long, but does not depend on the syntax of each database. It is good for whoever needs to support several.

### The object does not change

I loaded a product with a price of 46, called the procedure, and looked:

| | Price |
|---|---|
| In the database | 69 |
| In the object | **46** |

Hibernate does not know what happened inside. If you change this object afterwards, the old price goes back to the database. Call `em.refresh(product)`, or do it in a transaction without loading anything before.

### `commit` inside the procedure

It serves for cleaning in batches. But, called from a `@Transactional` method, it gives an error:

```text
ERROR: invalid transaction termination
```

It worked with `JdbcTemplate`, outside any transaction.

### Is it worth writing new ones?

| Good reasons | Bad reasons |
|---|---|
| Many rows that do not need to travel to the application | "it is always faster" |
| Several systems use the same rule | hiding business rules |
| Already exists and works | avoiding a deploy |

A single `update` with a `where` solves most cases without a procedure.

## Trade-offs

- **Version them like code,** with Flyway or Liquibase. A routine created by hand in production is lost in the next environment.
- **Test with the real database,** using Testcontainers. H2 does not execute PL/pgSQL.
- **They are harder to debug,** and the CPU of the database is more difficult to increase than that of the application.

## Documentation Links

- [Jakarta Persistence API — StoredProcedureQuery](https://jakarta.ee/specifications/persistence/3.2/apidocs/jakarta.persistence/jakarta/persistence/StoredProcedureQuery.html) — doc
- [Jakarta Persistence API — NamedStoredProcedureQuery](https://jakarta.ee/specifications/persistence/3.2/apidocs/jakarta.persistence/jakarta/persistence/NamedStoredProcedureQuery.html) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
