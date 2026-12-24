---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A search screen has optional filters, and the query is assembled in pieces. In this type of code, the name of the field is usually a text:

```java
book.get("titel")      // it should be "title"
```

It compiles. The mistake only appears when somebody uses that filter. Hibernate can generate a class, `Book_`, with the names of the fields:

```java
book.get(Book_.titel)  // does not compile
```

| Mistake | With text | With `Book_` |
|---|---|---|
| Wrong name | `Could not resolve attribute 'titel'`, when running | **Does not compile** |
| Comparing a number with a text | Not checked by the compiler | **Does not compile** |

This lesson shows how to turn it on, and when it is worth it.

## Use Cases

- Search screens with filters that may or may not come.
- Renaming a field and having the compiler show what broke.
- Projects that already use the Criteria API.

## Deep Dive

I ran everything with Quarkus 4.0.

### Turning it on

Hibernate already comes with Quarkus, but the generator needs to be declared. In Maven:

```xml
<plugin>
    <artifactId>maven-compiler-plugin</artifactId>
    <configuration>
        <annotationProcessorPathsUseDepMgmt>true</annotationProcessorPathsUseDepMgmt>
        <annotationProcessorPaths>
            <path>
                <groupId>org.hibernate.orm</groupId>
                <artifactId>hibernate-processor</artifactId>
            </path>
        </annotationProcessorPaths>
    </configuration>
</plugin>
```

The line `UseDepMgmt` uses the same version of Hibernate that Quarkus uses. In Gradle:

```gradle
annotationProcessor enforcedPlatform("io.quarkus.platform:quarkus-bom:4.0.2")
annotationProcessor 'org.hibernate.orm:hibernate-processor'
```

I tested the Maven version. When compiling, a class `Book_` appears for each entity `Book`.

### Using it

```java
List<Book> search(String title, Integer minPages) {
    var cb = em.getCriteriaBuilder();
    var query = cb.createQuery(Book.class);
    var book = query.from(Book.class);

    var filters = new ArrayList<Predicate>();
    if (title != null)    filters.add(cb.equal(book.get(Book_.title), title));
    if (minPages != null) filters.add(cb.greaterThan(book.get(Book_.pages), minPages));

    query.where(filters.toArray(new Predicate[0]));
    return em.createQuery(query).getResultList();
}
```

Notice: `from` receives `Book.class`, the entity. `Book_` only enters in `get`. If you write `from(Book_.class)`, it does not compile.

### What else this generator does

The same dependency also creates the [Jakarta Data repositories](jakarta-data-repositories), and there it checks even the text of the queries. If your queries are fixed, prefer that path: it is much shorter than the Criteria API.

### Which one to use

| Query | Use |
|---|---|
| Fixed | JPQL, Panache or Jakarta Data |
| With filters that change | Criteria API with `Book_` |

## Trade-offs

- **The Criteria API is long**: what takes ten lines here takes one in JPQL. Use it only when the query really changes.
- **Do not edit nor commit `Book_`**: it is created again at each compilation, inside `target`.
- **The IDE may complain at first**: compile once, so that the classes exist.

## Documentation Links

- [Hibernate ORM guide — Static metamodel](https://quarkus.io/guides/hibernate-orm) — source guide covering `hibernate-processor` setup and `CriteriaBuilder` usage with generated metamodel classes.
