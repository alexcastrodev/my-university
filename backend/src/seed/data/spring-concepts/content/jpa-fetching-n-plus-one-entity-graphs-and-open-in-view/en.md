---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

`author.getBooks()` looks like reading a field. In JPA it can be a trip to the database. When it is inside a loop, one screen turns into a hundred queries, and nothing in the code shows it. In 2014 Chen and colleagues studied performance anti-patterns in systems that use object-relational mapping. They concluded that developers write this code without seeing its effect on the database, and that fixing the cases they found improved response time by up to 98%.

This concept covers the most common one, N+1, the ways to fix it, and a Spring Boot setting that hides it and also holds database connections: open-in-view. Everything was measured with Spring Boot 4.2.1, Hibernate 7.4 and PostgreSQL 18, with 100 authors and 5 books each.

## Use Cases

- **A list that slows down as data grows**, although each query is fast.
- **`LazyInitializationException`** when turning an entity into JSON.
- **A connection pool that runs out** with the database idle.
- **Reviewing a pull request** that adds a relationship to an entity returned by an endpoint.

## Deep Dive

### N+1, counted

```java
@Transactional(readOnly = true)
public int countBooks() {
    int total = 0;
    for (Author author : authors.findAll()) {   // 1 query
        total += author.books.size();           // +1 query per author
    }
    return total;
}
```

| Way | Queries | Time |
|---|---|---|
| lazy, in the loop | **101** | 35 ms |
| lazy with batch of 50 | 3 | 5 ms |
| `join fetch` | 1 | 9 ms |
| `@EntityGraph` | 1 | 7 ms |
| projection | 1 | 6 ms |

The database was on the same machine. With 1 ms of network for each trip, the first row gains another 100 ms, and the others almost nothing.

### See it before fixing

Count the queries, instead of trusting your reading of the code. `spring.jpa.properties.hibernate.generate_statistics=true` enables the counters, and a test can protect the result:

```java
Statistics stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
stats.clear();
library.countBooks();
assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
```

### join fetch and @EntityGraph

```java
@Query("select a from Author a left join fetch a.books")
List<Author> findAllWithBooks();

@EntityGraph(attributePaths = "books")
@Query("select a from Author a")
List<Author> findAllGraph();
```

They generate the same kind of query. The first is written in the query, the second is a declaration that also works on derived methods such as `findByName`. In both, the decision belongs to the **query**. Changing the mapping to `FetchType.EAGER` would load the books on every screen, including those that do not show them.

Two collections at the same time do not work when both are `List`:

```
MultipleBagFetchException: cannot simultaneously fetch multiple bags: [Author.awards, Author.books]
```

Switching to `Set` makes the error go away and leaves a Cartesian product: 5 books times 3 awards are 15 rows per author. Fetch one collection with `join fetch` and the other in batch.

### Batch, the safety net

```properties
spring.jpa.properties.hibernate.default_batch_fetch_size=50
```

With one line and no code change, the loop went from 101 queries to 3: one for the authors, and one for each 50 collections. It is worth having in every application, because it limits the damage of the N+1 nobody has noticed.

### Pagination with join fetch

You will read that `join fetch` with `Pageable` loads the whole table and cuts it in memory. It was so for many years. On this version, the SQL was:

```sql
select ... from (select ... from author order by id offset ? rows fetch first ? rows only) a
left join book b on a.id = b.author_id
```

The limit went to a subquery, and for a page of 10 authors, 60 entities were loaded (10 authors and 50 books), and not 600. On another version or database, check the SQL. The way that works everywhere is to do it in two steps, first the page of ids and then the data:

```java
List<Long> ids = authors.findIds(PageRequest.of(0, 10));
List<Author> page = authors.findWithBooks(ids);        // where a.id in :ids
```

### Projection: often there is no need for the entity

For a screen that shows the name and the number of books, ask for that:

```java
record AuthorRow(String name, long books) {}

@Query("""
    select new com.example.AuthorRow(a.name, count(b))
    from Author a left join a.books b group by a.id, a.name""")
List<AuthorRow> rows();
```

It is one query, it brings only what is used, and there is no lazy relationship left to fire by accident. Entities are for changing data.

### Open-in-view

Spring Boot leaves the session open until the end of the HTTP response, by default, and logs a warning at startup that few people read. The endpoint below works because of that:

```java
@GetMapping("/authors")
List<Author> all() { return authors.findAll(); }
```

| `spring.jpa.open-in-view` | Queries | Response |
|---|---|---|
| `true` (default) | 101, most of them while writing the JSON | 200 |
| `false` | 1 | 500, the lazy collection fails |

With `true` the N+1 is hidden. With `false` it becomes an error, during development, in the right place:

```
LazyInitializationException: Cannot lazily initialize collection of role 'Author.books' (no session)
```

There is a second effect, and it costs more. The connection stays with the request until the end. An endpoint made a short query and then a 300 ms call to another service. For 40 simultaneous requests and a pool of 10:

| `open-in-view` | Total time |
|---|---|
| `true` | 1,259 ms |
| `false` | 335 ms |

With `true`, the 10 connections were held by requests that no longer needed them, and the others waited in line. The database had nothing to do.

```properties
spring.jpa.open-in-view=false
```

In a new project, turn it off on the first day. In an existing one, each `LazyInitializationException` that appears is an N+1 that was already there. Fix it with one of the queries above, in the service, and return a DTO.

## Trade-offs

- **`join fetch` repeats the parent's data in each row.** With one collection of a few items it is the best option. With wide parents or large collections, batch loading transfers less.
- **Batch does not reach 1.** It is a safety net. In the hot path, write the query.
- **Projection needs more code.** One type and one query for each screen, in exchange for a predictable cost.
- **Turning open-in-view off exposes errors.** That is the goal, and on an old system it calls for a gradual migration with tests on the endpoints.
- **Do not solve it with `EAGER`.** It is permanent, applies to every query, and a JPQL `findAll` still makes N+1 with it:
  ```java
  @OneToMany(fetch = FetchType.EAGER)   // still one query per author in JPQL
  ```

## Documentation Links

- [Detecting Performance Anti-patterns for Applications Developed Using Object-Relational Mapping (Chen et al., ICSE 2014)](https://doi.org/10.1145/2568225.2568259) - paper
- [Hibernate ORM User Guide: Fetching](https://docs.hibernate.org/orm/7.4/userguide/html_single/#fetching) - doc
- [Spring Data JPA Reference: Query Methods](https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html) - doc
- [Spring Boot Reference: SQL Databases](https://docs.spring.io/spring-boot/reference/data/sql.html) - doc
