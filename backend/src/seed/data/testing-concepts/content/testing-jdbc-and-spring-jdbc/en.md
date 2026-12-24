---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When you write SQL in the code, the compiler does not check it. The test is the first place where the query really runs. This lesson shows how to test plain JDBC and the classes of Spring with a real database, and which cases find errors.

## Use Cases

- Test a query with filters and joins.
- Verify that each column goes to the correct field.
- Guarantee that a search accepts any text from the user.

## Deep Dive

I ran everything with Spring Boot 4.2.1 and PostgreSQL 17.

### The code

```java
@Repository
class CustomerDao {
  record Row(String email, String name) {}

  private final JdbcClient jdbc;

  CustomerDao(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  List<Row> searchByName(String text) {
    return jdbc.sql("select email, name from customers where name like :text")
        .param("text", "%" + text + "%")
        .query(Row.class)
        .list();
  }
}
```

`JdbcClient` is the current form. `JdbcTemplate` (with `?`) and `NamedParameterJdbcTemplate` (with `:name`) continue to work and are tested in the same way. In plain JDBC, you also open and close the connection yourself.

### The test

```java
@JdbcTest
@Import({Database.class, CustomerDao.class})
class CustomerDaoTest {
  @Autowired CustomerDao dao;
  @Autowired JdbcTemplate jdbc;

  @Test
  void findsAPartOfTheName() {
    jdbc.update("insert into customers (id, email, name) values (1, 'a@x.com', 'Ana Lima')");
    jdbc.update("insert into customers (id, email, name) values (2, 'b@x.com', 'Bruno')");

    var found = dao.searchByName("Lima");

    assertEquals(List.of(new CustomerDao.Row("a@x.com", "Ana Lima")), found);
  }
}
```

- `@JdbcTest` starts only the database part and undoes the data at the end of each test.
- The tables come from your migrations or from a `schema.sql`. `@JdbcTest` does not start Hibernate, so `ddl-auto` creates nothing: my first execution failed with `relation "customers" does not exist`.
- `Database` is the PostgreSQL in a container of the lesson `spring-boot-testing`.
- Insert at least one row that must **not** appear. Without Bruno, a query without `where` would pass.
- Compare the whole object. It is what reveals two exchanged columns.

### Four cases that find errors

| Case | What I measured |
|---|---|
| no row, with `.single()` | throws `EmptyResultDataAccessException`; use `.optional()` if it is normal |
| a field of the record that is not in the `select` | throws an error; it does not become `null` |
| a parameter with the wrong type | PostgreSQL refuses |
| the user searches for `%` | **returns everybody** |

### The search for `%`

The `:text` protects against SQL injection, but `%` and `_` have a meaning in `like`. I had two customers, `Ana` and `100% off`. The search for `%` returned both. If the search is of a public site, a single character lists the table.

```java
String safe = text.replace("!", "!!").replace("%", "!%").replace("_", "!_");
// ... where name like :text escape '!'
```

With the escape, only `100% off` came back.

### Why not H2

An H2 in memory starts faster, but it is another database. In a previous lesson, it refused `on conflict do update`, which PostgreSQL accepts. And there is the opposite, the worse case: it accepts something that production refuses.

## Trade-offs

- **A test per query, not per method that only calls it.** Test the queries with conditions, joins and grouping.
- **Few rows do not show slowness.** For this, use `explain analyze` with a quantity similar to production.
- **Do not test the SQL text.** Compare what it returns. This way, you can rewrite the query.

## Lab

In this lab you get `CountryDao` **already built and working** and a test class with the database already prepared. Your job is to write the tests that run real SQL against a fresh in-memory H2 database for every test, the way the article shows for plain JDBC and for Spring's `JdbcTemplate`. The core idea is to feel that, in a DAO test, what matters is proving the SQL and the row mapping: a `RowMapper` that reads the wrong column still returns *a* `Country`, and only an assert on every field catches the mistake.

**The scenario**

A small DAO on top of `JdbcTemplate`, with no connection or resource-cleanup boilerplate.

- `CountryDao`: `findAll()`, `findByCodeName(codeName)`, `findByNameStartingWith(prefix)` and `insert(country)`. The first ones use positional `?` placeholders, but `findByNameStartingWith` uses `NamedParameterJdbcTemplate` with a named `:prefix`.
- `Country`: a record with `id`, `name` and `codeName`.
- `CountryDaoTest`: `setUp()` already creates the embedded H2, the `country` table and three known rows (France/FR, Germany/DE, Finland/FI), and `tearDown()` drops the table. That part is done, and every test starts from the same state with nothing shared.

**What you will do, step by step**

1. **List everything (TODO-00).** Call `findAll()` and check that it returns exactly 3 countries, the ones seeded in `setUp()`.
2. **Check the mapping (TODO-01).** Call `findByCodeName("FR")` and assert on every field of the `Country` (id, name and codeName), not just that a row came back.
3. **The no-result case (TODO-02).** Call `findByCodeName("XX")` and check that it throws `EmptyResultDataAccessException`. This is `JdbcTemplate` translating an empty `ResultSet` into Spring's unchecked hierarchy, not a raw `SQLException`.
4. **Named parameter and LIKE (TODO-03 and TODO-04).** `findByNameStartingWith("F")` must return exactly 2 (France and Finland, not Germany), which proves `:prefix` is really bound into the `LIKE` pattern. With the prefix "Z", the result must be an empty list, neither `null` nor an exception.
5. **Insert and read back (TODO-05).** `insert(...)` a new country (for example id 4, "Spain", "ES") and then `findByCodeName("ES")`, comparing with what you inserted. This proves the insert persisted, not just that the method returned without throwing.

**How you know you are done**

`mvn test` is all green. You can explain why every test always sees the same three countries, why the TODO-01 assert looks at all fields and which SQL mistake the "F" prefix test would catch (matching everything or nothing).

**Optional challenges**

- **TODO-06:** query `select count(*) from country` directly with `jdbcTemplate`, bypassing `CountryDao`, as an independent check that `insert()` wrote exactly one row.

**Prerequisites:** JUnit 5 fundamentals (`@Test`, `@BeforeEach`/`@AfterEach`, `assertThrows`) and reading `CountryDao` and `Country` in `src/main/java` before writing any test.

**How to run it:** clone the repository, go into `testing-concepts/testing-jdbc-and-spring-jdbc` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/testing-jdbc-and-spring-jdbc test`). The test methods start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- [Data Access with JDBC — Spring Framework reference](https://docs.spring.io/spring-framework/reference/data-access/jdbc.html) — doc
- [`JdbcTemplate` / `NamedParameterJdbcTemplate` — Spring Framework](https://docs.spring.io/spring-framework/reference/data-access/jdbc/core.html) — doc
- [`@JdbcTest` auto-configuration — Spring Boot reference](https://docs.spring.io/spring-boot/appendix/test-auto-configuration/index.html) — doc
- [JUnit in Action, 3rd Ed. — Ch. 19.1–19.3, "Testing database applications" (JDBC, Spring JDBC), pp. 373–388 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
