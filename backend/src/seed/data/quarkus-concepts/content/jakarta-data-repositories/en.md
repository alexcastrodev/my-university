---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You write only the interface, and the code is generated when compiling:

```java
@Repository                                   // jakarta.data.repository
public interface Library extends CrudRepository<Book, Long> {

    @Find
    Optional<Book> byTitle(String title);

    @Query("where pages > :min order by pages")
    List<Book> biggerThan(int min);

    @Query("delete from Book where pages < :min")
    long removeSmall(int min);
}
```

The best part is what happens when you make a mistake:

| Mistake | When it appears |
|---|---|
| `byTitle(String titel)` | When **compiling**: `no matching field named 'titel'` |
| `where pagess > :min` | When **compiling**: `Could not interpret path expression 'pagess'` |
| The same in Panache | Only when running |

But it works in a different way from the JPA you know, and there are two surprises to learn before using it.

## Use Cases

- Repositories with fixed queries, checked by the compiler.
- Those who come from Spring Data and want something similar.
- Avoiding automatic saves that nobody asked for.

## Deep Dive

I ran everything with Quarkus 4.0. You need the `jakarta.data-api` dependency, and the `hibernate-processor` [declared in the build](static-metamodel-with-hibernate-processor).

Do not forget `@Repository`. Without it, the application did not even build: `Unsatisfied dependency for type Library`.

### Surprise 1: changing the object does not save

In normal JPA, changing a field inside a transaction is enough. Here it is not:

```java
@Transactional
void change() {
    Book book = library.byTitle("t5").orElseThrow();
    book.pages = 777;
    library.update(book);      // without this line, nothing is saved
}
```

| | Pages afterwards |
|---|---|
| Without `update` | 50, the old value |
| With `update` | 777 |

These repositories use a session **without memory** (stateless). It is simpler to understand: only what you ask for goes to the database.

### Surprise 2: `@Delete` without a parameter

What does this method do?

```java
@Delete
void removeExpired();
```

The name says "expired", but nobody reads the name. Without a parameter, there is no filter: it **erased all 61 books** of my table. Give a parameter, or write the query:

```java
@Delete
long byPages(int pages);       // only those with this number of pages
```

### Not finding

If the method returns `Book` and there is none, it throws `NoResultException`. Use `Optional<Book>` when it is normal not to find.

### Another persistence unit

```java
@Repository(dataStore = "users")
public interface Clients extends CrudRepository<Client, Long> { }
```

I did not run this one. The name is that of the [persistence unit](multiple-persistence-units-in-quarkus).

## Trade-offs

- **It is not the same as Spring Data**: here the name of the method does not create the query. What counts are the parameters and the annotations.
- **Without a session, there is no lazy loading as in JPA**: search for the related data in the query itself, with `join fetch`.
- **Filters that change do not fit**: for a search screen, use the Criteria API.
- **Choose one style per project**: mixing it with Panache makes some changes save on their own, and others not.

## Documentation Links

- [Hibernate ORM guide — Jakarta Data repositories](https://quarkus.io/guides/hibernate-orm) — source guide covering `CrudRepository`, `@Query`/`@Find`/`@Delete`, `@Repository(dataStore=...)`, and method-level security on repositories.
