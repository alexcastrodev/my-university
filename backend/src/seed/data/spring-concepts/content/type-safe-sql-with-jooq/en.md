---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A report with six optional filters. In JPA it becomes a `Specification` that nobody understands. In `JdbcClient` it becomes a string put together with `if`s, and a renamed column is only discovered when someone opens the screen.

**jOOQ** reads the schema of your database and generates Java classes from it: `BOOK.TITLE` is a field, with a type. You write SQL, in Java, and the compiler checks the names and the types.

This concept shows where it helps, compares three ways of fetching a list inside another, and shows two traps: one of security, and one that only appears when running.

## Use Cases

- **Searches with optional filters.**
- **Reports**: window functions, grouping, things that JPQL does not reach.
- **A database that already exists**, with its own schema, that the application does not control.
- **Alongside JPA**: JPA to change data, jOOQ for the difficult readings.

## Deep Dive

### The schema becomes code

In the build, the generator connects to a database that already has the migrations applied and writes the classes. Then the condition with optional filters is an ordinary list:

```java
List<String> search(DSLContext db, String title, String country, BigDecimal max) {
    var where = new ArrayList<Condition>();
    if (title != null) where.add(BOOK.TITLE.containsIgnoreCase(title));
    if (country != null) where.add(BOOK.author().COUNTRY.eq(country));
    if (max != null) where.add(BOOK.PRICE.le(max));

    return db.select(BOOK.TITLE).from(BOOK).where(where)
            .orderBy(BOOK.ID).limit(3).fetch(BOOK.TITLE);
}
```

An empty list means no filter. `BOOK.author()` follows the foreign key, and jOOQ writes the `join` by itself.

### The renamed column

I renamed `title` to `name` in the database, and generated again:

```text
J.java:[8,42] cannot find symbol
  symbol:   variable TITLE
```

The error came with the line, in each place that uses it, before the deploy. With SQL in a string, the same change compiles.

For this to be worth something, the generator has to read the schema **that the migrations create**, in every build: a disposable PostgreSQL, Flyway, and then the generator. If someone generates by hand and forgets, the compiler checks against an old photograph.

### A list inside another

1,000 authors, with 20 books each. With `multiset`, the inner list comes in the same query, already in the right type:

```java
record BookView(int id, String title, BigDecimal price) {}
record AuthorView(int id, String name, List<BookView> books) {}

List<AuthorView> authors = db.select(AUTHOR.ID, AUTHOR.NAME,
        multiset(select(BOOK.ID, BOOK.TITLE, BOOK.PRICE).from(BOOK)
                .where(BOOK.AUTHOR_ID.eq(AUTHOR.ID)).orderBy(BOOK.ID))
            .convertFrom(r -> r.map(mapping(BookView::new))))
    .from(AUTHOR).orderBy(AUTHOR.ID)
    .fetch(mapping(AuthorView::new));
```

I compared it with the two usual ways. The three return exactly the same:

| Form | Queries | Time |
|---|---|---|
| one query per author (N+1) | 1,001 | 71.8 ms |
| `multiset` | 1 | 28.8 ms |
| `join`, grouping in Java | 1 | **11.1 ms** |

The database was on the same machine. With a network of 1 ms in between, the first line gains 1 second.

`multiset` **is not the fastest**: the database puts together a JSON for each author, and jOOQ reads it. What it saves is the grouping code. And it wins when there are **two** lists: an author with 20 books and 10 awards comes back from the `join` as 200 rows, and from two `multiset`s as 1.

### With Spring

`spring-boot-starter-jooq` gives you the `DSLContext`, already configured. It takes part in `@Transactional`: I wrote one row with jOOQ and another with `JdbcClient`, in the same method, and threw an exception. Both were undone. And the errors arrive translated, such as `DuplicateKeyException`.

### Trap 1: plain SQL is still injection

The fields and values of jOOQ go as parameters. But it accepts pieces of SQL in text, for what it does not cover, and there the protection ends:

```java
condition("title = '" + title + "'")   // 20,000 rows with: x' or '1'='1
condition("title = ?", title)          // 0 rows
```

With the common way, searching for `' or 1=1 --` returned nothing, as it should. Search the project for `condition("`, `field("` and `execute("` with a `+`.

### Trap 2: compiles, and does not run

I wanted the 2 most expensive books of each country, and used `qualify`, which exists in the library. It compiled. When running, on PostgreSQL:

```text
DataAccessException: SQL transformation Settings.transformQualify required.
SQL transformations are a commercial only feature.
```

The free edition has methods that only work in the paid one, or in a database that has that feature. The solution was the traditional form, a `row_number()` in a subquery, filtered outside. In other words: **every query needs a test that runs it**, on the real database. The compiler checks names and types, and not whether the database accepts it.

## Trade-offs

- **The license depends on the database.** PostgreSQL, MySQL, MariaDB and SQLite are in the free edition, in their latest versions. Oracle and SQL Server need the paid one. Check it before starting.
- **The build gets heavier.** It needs a database, or committed generated classes, with someone taking care that they are up to date.
- **It does not replace JPA in everything.** There is no change tracking, nor cascade. For saving an aggregate with its children, JPA writes less.
- **Mixing requires care.** jOOQ does not see what Hibernate has not sent to the database yet. In the same transaction, call `flush()` before reading.
- **You need to know SQL.** It is the point of the tool, and also the requirement.
- **For five simple queries, `JdbcClient` is enough.** jOOQ pays off when the queries are many, or change a lot.

## Documentation Links

- [jOOQ manual: Code generation](https://www.jooq.org/doc/latest/manual/code-generation/) - doc
- [jOOQ manual: MULTISET value constructor](https://www.jooq.org/doc/latest/manual/sql-building/column-expressions/multiset-value-constructor/) - doc
- [Spring Boot: SQL Databases, Using jOOQ](https://docs.spring.io/spring-boot/reference/data/sql.html) - doc
