---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

JPA has three ways of querying: JPQL, Criteria and native SQL. But the choice that most changes the time is another: bringing the entire object or only the columns. In my test, the second was more than 20 times faster. This lesson compares the options, and shows an injection that also works in JPQL.

## Use Cases

- Choose how to write a new query.
- Accelerate a list with many rows.
- Assemble a search with optional filters.

## Deep Dive

I ran everything with Hibernate 7.4 and PostgreSQL 17, with 50,000 products.

### JPQL: the default choice

```java
record ProductRow(Long id, String name, int price) {}

List<ProductRow> rows = em.createQuery("""
    select p.id, p.name, p.price
    from Product p
    where p.category = :category
    """, ProductRow.class)
    .setParameter("category", "books")
    .getResultList();
```

You write with the names of the classes, and it generates the SQL. A record receives the columns directly.

### Entity or only the columns?

The table has a description of 2,000 characters, which the list does not show:

| 50,000 rows | Time |
|---|---|
| Entity | 362 to 492 ms |
| Record with 3 columns | **13 to 14 ms**, after the first time |

The entity brings all the columns, and Hibernate keeps a copy of each one to discover changes. Use an entity when you will **change** it, and a record to **show** it.

### Injection also exists in JPQL

I searched for the name `x' or '1'='1`, which does not exist:

| | Found |
|---|---|
| Joining the text: `"... where p.name = '" + name + "'"` | **50,000** |
| With a parameter: `:name` | 0 |

Always use parameters. They serve for **values**, and not for names of columns: `order by :column` gives no error, and **does not sort**. For this, choose from a fixed list, or use the `Sort` of Spring Data.

### Criteria: optional filters

```java
CriteriaBuilder cb = em.getCriteriaBuilder();
CriteriaQuery<Product> query = cb.createQuery(Product.class);
Root<Product> product = query.from(Product.class);
List<Predicate> filters = new ArrayList<>();
if (category != null) filters.add(cb.equal(product.get("category"), category));
if (minPrice != null) filters.add(cb.greaterThan(product.get("price"), minPrice));
query.where(filters.toArray(new Predicate[0]));
```

It is longer, and is worth it when the filters change at each request. In Spring Data, `Specification` does the same with less code. For two or three fixed filters, JPQL is clearer.

### Native SQL

```java
@NativeQuery("select id, name from product where search @@ to_tsquery(:q)")
List<ProductRow> search(String q);
```

It is for what only your database has: text search, `jsonb`, `for update skip locked`. Many things no longer need it: `union` and `rank() over (...)` worked in the JPQL of Hibernate.

Before executing it, within a transaction, Hibernate sent my pending changes to the database, so the query saw the new price.

### Change many rows

To increase the price of 2,500 products:

| | SQL commands | Time |
|---|---|---|
| Load, change and save | 2,501 | 594 ms |
| `update Product p set ...` | **1** | **10 ms** |

The mass one does not update the objects already loaded (see `hibernate-first-and-second-level-cache`).

### When do you discover the error?

A wrong name of a field in JPQL gives an error when creating the query: `Could not resolve attribute 'nme'`. With `@Query` in a Spring Data repository, this happens when the application **starts**. In native SQL, only when executing. Have at least one test for each native one.

## Trade-offs

- **For complex reports, use SQL directly,** with `JdbcClient`. It is not a defeat.
- **Look at the generated SQL** in the lists that matter. A simple line of JPQL can hide several `join`s.
- **Do not mix the three for the same thing.** In general, it is enough for the team to know JPQL and SQL well.

## Documentation Links

- [Jakarta Persistence Specification — Jakarta Persistence Query Language (JPQL)](https://jakarta.ee/specifications/persistence/3.2/jakarta-persistence-spec-3.2#a4442) — doc
- [Jakarta Persistence API — CriteriaBuilder](https://jakarta.ee/specifications/persistence/3.2/apidocs/jakarta.persistence/jakarta/persistence/criteria/CriteriaBuilder.html) — doc
- [Hibernate ORM User Guide — Native Queries](https://docs.jboss.org/hibernate/orm/current/userguide/html_single/Hibernate_User_Guide.html#sql) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
