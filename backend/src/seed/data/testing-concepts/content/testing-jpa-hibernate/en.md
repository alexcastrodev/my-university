---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

With JPA, a test can pass **without reading anything from the database**. Hibernate keeps the objects in memory and returns the same one. This lesson shows how to avoid this with two commands, and how to count the queries to find slowness.

## Use Cases

- Verify that an entity is saved and read correctly.
- Test a unique column or a required column.
- Discover that a list makes one query per item.

## Deep Dive

I ran everything with Spring Boot 4.2.1, Hibernate and PostgreSQL 17.

### Hibernate delays and remembers

- **It delays:** `save` can only write down the change. The SQL goes later, in the `flush`.
- **It remembers:** `findById` of an object that is already in memory returns this object, without a query.

In production, saving and reading happen in different requests. In the test, they are in the same transaction. This is why the test deceives.

### What I measured

| Test | Without `flush` and `clear` | With them |
|---|---|---|
| repeated e-mail in a unique column | **passes** | fails: `DataIntegrityViolationException` |
| credit `10.999` in a column with 2 decimal places | reads `10.999` | reads `11.00` |

In the first column, the test verified the memory of Java.

### The correct test

```java
@DataJpaTest
@Import(Database.class)
class CustomersTest {
  @Autowired Customers customers;
  @Autowired TestEntityManager em;

  @Test
  void keepsTwoDecimalPlaces() {
    var ana = new Customer("ana@example.com", "Ana");
    ana.setCredit(new BigDecimal("10.999"));
    customers.save(ana);

    em.flush();   // sends the SQL
    em.clear();   // forgets the objects in memory

    var read = customers.findById(ana.getId()).orElseThrow();
    assertEquals(new BigDecimal("11.00"), read.getCredit());
  }
}
```

The rule: **prepare, `flush`, `clear`, and only then read**. To verify only an error of the database, `saveAndFlush` is enough.

The first case depends on how the id is generated. With `SEQUENCE`, `save` waits. With `IDENTITY`, the `insert` goes immediately, because only the database knows the id. Do not depend on this: call `flush`.

### Count the queries

I saved 20 customers with an address each, and the code went through the list reading the addresses:

```java
var statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
statistics.clear();

customers.findAll().forEach(c -> c.getAddresses().size());

assertEquals(1, statistics.getPrepareStatementCount());   // it was 21
```

One query for the list and one for **each** customer: 21. With 1,000 customers, 1,001. The solution is to search for everything together, with `@EntityGraph` or `join fetch`. The test prevents the problem from returning.

Turn on `spring.jpa.properties.hibernate.generate_statistics=true` in the tests.

### What to test

- Your `@Query`, and method names with several conditions.
- Rules of the table: unique, required, size.
- What is deleted together with the parent.

You do not need to test `save` and `findById`: they belong to Spring.

## Trade-offs

- **`@DataJpaTest` undoes everything at the end.** It is good for queries, but hides transaction errors (see `database-testing-prerequisites-and-transactions`).
- **With `@ServiceConnection`, the test uses the PostgreSQL of the container,** even with H2 in the project. I confirmed it with `select version()`.
- **The query count is sensitive.** Use it only in the important lists.

## Lab

In this lab you get `Country` and `CountryRepository` **already built and working** (a Spring Data JPA repository has no method bodies: Spring generates the implementation from the signature and the `@Query`). Your job is to write tests with `@DataJpaTest` and `TestEntityManager` that prove the generated queries are correct and that expose a subtler behavior: the persistence context buffers writes and only sends them to the database when it flushes.

**The scenario**

A country catalog mapped with JPA.

- `Country`: an entity with `id` (`GenerationType.IDENTITY`), `name` and `codeName`, with `setName` to mutate the name.
- `CountryRepository`: `findByCodeName` (returns an `Optional`) and `searchByNameFragment`, a JPQL query with `LIKE %:fragment%`.
- `CountryRepositoryTest`: `setUp()` already stores France, Finland and Germany with `persistAndFlush` and clears the persistence context. There is also a `readNameFromDatabaseDirectly(id)` helper that queries the database with a plain `JdbcTemplate`, bypassing Hibernate. It is what lets a test see what is actually stored, independent of what the persistence context believes.

**What you will do, step by step**

1. **Find by code (TODO-00).** `findByCodeName("FR")` must return a present `Optional` with a `Country` named "France".
2. **Unknown code (TODO-01).** `findByCodeName("XX")` returns an empty `Optional`, with no exception. Compare with the `CountryDao` in the JDBC lab, which threw.
3. **Search by fragment (TODO-02).** `searchByNameFragment("ranc")` must return exactly one country, "France", which proves the `LIKE` matches a fragment anywhere, not just a prefix or an exact name.
4. **The key exercise: flush (TODO-03).** Fetch France with `entityManager.find(Country.class, franceId)` and call `setName("New France")`, with no `save`/`persist`, relying on dirty checking. Right after, check that `readNameFromDatabaseDirectly(franceId)` STILL returns "France": the setter only changed the in-memory entity, and Hibernate has not sent the UPDATE. Call `entityManager.flush()` and check that the helper now returns "New France".
5. **IDENTITY and the immediate id (TODO-04).** Do `entityManager.persist(new Country("Spain", "ES"))`, not `persistAndFlush`, and check that `getId()` is already non-null without any flush from you. With IDENTITY only the database auto-increment generates the id, so Hibernate has to run the INSERT right away, unlike a deferred strategy such as SEQUENCE.

**How you know you are done**

`mvn test` is all green. You can explain why the direct read still saw the old value before the flush and when Hibernate flushes on its own, and why the INSERT happens at `persist()` with IDENTITY.

**Optional challenges**

- **TODO-05:** save a new country with `countryRepository.save(new Country("Italy", "IT"))` and check that `count()` is now 4 (the 3 from `setUp()` plus the new one).

**Prerequisites:** the `testing-jdbc-and-spring-jdbc` lab (or equivalent JDBC/H2 testing background) and reading `Country` and `CountryRepository` in `src/main/java`, noting the `GenerationType.IDENTITY`.

**How to run it:** clone the repository, go into `testing-concepts/testing-jpa-hibernate` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/testing-jpa-hibernate test`). The test methods start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- [Jakarta Persistence (JPA) migration — `javax` to `jakarta` (Hibernate 6 ORM guide)](https://docs.jboss.org/hibernate/orm/6.0/migration-guide/migration-guide.html) — doc
- [Data JPA & `@DataJpaTest` — Spring Boot reference](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html#testing.spring-boot-applications.autoconfigured-spring-data-jpa) — doc
- [Testcontainers for Java — official documentation](https://java.testcontainers.org/) — doc
- [`@ServiceConnection` (Testcontainers integration) — Spring Boot reference](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html) — doc
- [JUnit in Action, 3rd Ed. — Ch. 19.4–19.6, "Testing database applications" (Hibernate, Spring Hibernate), pp. 388–397 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
