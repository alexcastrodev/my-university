---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Hibernate has two caches. The first is always turned on, and can give you an old value without warning. The second you turn on, and it avoids going to the database, but does not notice changes made by SQL. This lesson provokes the two situations, and shows how to exit them.

## Use Cases

- Understand why the object did not change after an `update`.
- Avoid searching for the same countries thousands of times.
- Decide if the second level is worth it.

## Deep Dive

I ran everything with Hibernate 7.4 and PostgreSQL 17, counting the SQL commands.

### First level: within the transaction

| Two times in the same transaction | SQL |
|---|---|
| `find(Product.class, 1)` | **1** |
| `from Product where id = 1` | **2** |

`find` looks at the cache first. A query always goes to the database. But, in both, you receive the **same object**.

### The old value

I loaded a product. Another program changed the price to 999. I made the **query** again:

| | Price |
|---|---|
| In the database | 999 |
| What the query returned | **2, the old one** |
| After `refresh(product)` | 999 |

The query went to the database, brought 999, and Hibernate discarded it, because it already had the object in memory. It is on purpose: within a transaction, an object does not change by itself.

### The mass update that was undone

An `update` in JPQL goes straight to the database, and does not change the loaded objects:

```java
Product p = em.find(Product.class, 4L);
p.setPrice(1);
em.createQuery("update Product p set p.price = 500 where p.id = 4").executeUpdate();
p.setName("new");
// at the end of the transaction, the price in the database is 1
```

The 500 was lost: when saving the name, Hibernate wrote all the columns of the object, with the old price. In Spring Data, ask for the cleaning:

```java
@Modifying(flushAutomatically = true, clearAutomatically = true)
@Query("update Product p set p.price = :price where p.category = :category")
int updatePrice(int price, String category);
```

### Second level: among transactions

```java
@Entity
@Cacheable
@Cache(usage = CacheConcurrencyStrategy.READ_WRITE)
class Country { ... }
```

It needs a library, such as `hibernate-jcache` with Caffeine, and the configuration `hibernate.cache.region.factory_class=jcache`.

| `find` of a country, in another transaction | SQL |
|---|---|
| Without the second level | 1 |
| With it | **0** |

Then I changed the name with an `update` by **SQL**, outside Hibernate. `find` continued to give the old name. The same happens with a script, another application, or a second server with its own cache in memory. Set a deadline, and use it only in data that almost never changes.

### Query cache

It keeps the result of a query, if you ask for it (`setHint("org.hibernate.cacheable", true)`). The second time was 0 SQL. But **any** change in the table discards everything: I inserted one country that was not even in the result, and the next query went to the database again. In a table with constant writes, it only gets in the way.

### Before turning on the second level

1. Look for repeated queries (N+1). It is almost always the real problem.
2. See if an index solves it.
3. Consider Spring's `@Cacheable` on the service: it keeps the ready answer, and you decide when to delete it.

## Trade-offs

- **A long transaction accumulates objects in memory.** For many rows, call `clear()` in batches, or use a projection.
- **With several servers,** use a shared cache (Redis) or a short deadline.
- **Measure:** `hibernate.generate_statistics=true` shows hits and misses. Do not leave it on without need.

## Documentation Links

- [Hibernate ORM User Guide — Caching](https://docs.jboss.org/hibernate/orm/current/userguide/html_single/Hibernate_User_Guide.html#caching) — doc
- [Jakarta Persistence API — EntityManager.find](https://jakarta.ee/specifications/persistence/3.2/apidocs/jakarta.persistence/jakarta/persistence/EntityManager.html) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
