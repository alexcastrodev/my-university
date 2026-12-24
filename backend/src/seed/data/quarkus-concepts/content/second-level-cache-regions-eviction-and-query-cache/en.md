---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Some data almost never changes: countries, categories, types of product. Even so, the application searches for it in the database all the time. With one annotation, Hibernate keeps it in memory:

```java
@Entity
@Cacheable
public class Country {
    @Id Long id;
    String name;
}
```

I searched for 100 records by id, 5,000 times:

| | Time | Queries to the database |
|---|---|---|
| Without `@Cacheable` | 2,797 ms | 5,000 |
| With `@Cacheable` | **108 ms** | **0** |

It is the **second-level cache**. The first level only lasts one transaction, and this one is shared by all of them.

## Use Cases

- Lists that change little: countries, settings, categories.
- Reducing the load on the database.
- Understanding why the application shows an old value.

## Deep Dive

I ran everything with Quarkus 4.0 and PostgreSQL 18. You do not need another dependency: the cache comes with it.

### It only works by id

| Search | 10 times | Queries |
|---|---|---|
| `em.find(Country.class, 1L)` | From the cache | 0 |
| `from Country where name = ...` | From the database | 10 |
| The same query, with the hint | From the cache | 1 |

```java
em.createQuery("from Country where name = :name", Country.class)
    .setParameter("name", name)
    .setHint("org.hibernate.cacheable", true)
    .getResultList();
```

### The trap of the lists

`@Cacheable` does not keep the lists of the entity. For them there is `@Cache`. But look at what happened with a country with 20 cities:

| What is in the cache | Queries |
|---|---|
| Nothing | 1 |
| Only the list | **20** |
| The list **and** the city | 0 |

The cache of the list only keeps the **ids**. Without `City` in the cache, Hibernate searches for each one separately. It got worse than without a cache. So, always both:

```java
@Entity
@Cacheable
public class Country {
    @Id Long id;

    @OneToMany(mappedBy = "country")
    @Cache(usage = CacheConcurrencyStrategy.READ_WRITE)     // org.hibernate.annotations
    List<City> cities;
}

@Entity
@Cacheable                                                  // do not forget this one
public class City {
    @Id Long id;
    @ManyToOne Country country;
}
```

### Who changes the data matters

| Who changed it | Does the cache notice? |
|---|---|
| The application itself, even with an `update` in JPQL | Yes |
| Another program, or you, directly in the database | **No**: it continued showing the old value |
| Another copy of the application | **No**: each one has its own cache |

To clean it by hand:

```java
em.getEntityManagerFactory().getCache().evict(Country.class);
```

### Size and time

By default, each entity keeps up to 10,000 items, and an item leaves after 100 seconds without use:

```properties
quarkus.hibernate-orm.cache."shop.Country".memory.object-count=1000
quarkus.hibernate-orm.cache."shop.Country".expiration.max-idle=60s
```

Notice: it is time **without use**. An item that is read all the time never leaves, even if it is old.

## Trade-offs

- **Use it for what almost never changes**: price and stock are bad candidates.
- **With several copies of the application, accept old values**: or use a shared cache, such as Redis.
- **Measure first**: a query by id is already fast. It is worth it when it repeats thousands of times.
- **The cache of queries is erased with any change in the table**: in a table that is written all the time, it only gets in the way.

## Documentation Links

- [Hibernate ORM guide — Quarkus](https://quarkus.io/guides/hibernate-orm) — source guide covering `@Cacheable`, cache region naming, `quarkus.hibernate-orm.cache."region".*` memory/expiration properties, and query caching via the `org.hibernate.cacheable` hint.
