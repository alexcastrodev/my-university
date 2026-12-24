---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

These three lines solve two problems of anyone who uses JPA with Hibernate:

```properties
spring.jpa.properties.hibernate.jdbc.batch_size=50
spring.jpa.properties.hibernate.order_inserts=true
spring.jpa.properties.hibernate.order_updates=true
```

| | Without | With |
|---|---|---|
| Saving 5,000 authors and 5,000 books, alternating | 2,348 ms | **117 ms** |
| 400 transactions updating the same 2 books | **325 failed** | 0 failed |

This lesson shows what each line does, and the case in which they change nothing.

## Use Cases

- Importing many records.
- `deadlock detected` errors that appear from time to time.
- Reducing the load on the database without changing code.

## Deep Dive

I ran this with Spring Boot 4.2, Hibernate 7.4 and PostgreSQL 18, on the same machine. Each time is the middle one of 5 runs.

### Saving faster

`batch_size` groups commands, to send several at once. But it can only group commands to the **same table**. And the code usually alternates:

```java
for (Order order : orders) {
    em.persist(order.author());
    em.persist(order.book());
}
```

Author, book, author, book: each change of table closes the group. See the result:

| Configuration | Time |
|---|---|
| Nothing | 2,348 ms |
| Only `batch_size=50` | 2,002 ms |
| `batch_size=50` + `order_inserts` | **117 ms** |

`batch_size` alone almost did not help. `order_inserts` puts all the authors first, and then all the books. And now the groups are full.

### When it changes nothing: `IDENTITY`

```java
@GeneratedValue(strategy = GenerationType.IDENTITY)   // 2,134 ms: never groups
@GeneratedValue(strategy = GenerationType.SEQUENCE)   // 117 ms
```

With `IDENTITY`, it is the database that creates the number, at the moment of the `INSERT`. Hibernate needs this number right away, so it sends one at a time. If you save a lot, use `SEQUENCE`, with a large `allocationSize`: I used 1,000.

### Updating without a deadlock

A **deadlock** is when two transactions wait for each other. It happens when they touch the same rows in opposite orders:

```text
Transaction 1: locks book A, wants book B
Transaction 2: locks book B, wants book A
```

The database notices it and kills one of them. I made 400 transactions like this, 8 at a time:

| | Worked | Deadlock |
|---|---|---|
| Default | 75 | **325** |
| `order_updates=true` | 400 | 0 |

With `order_updates`, Hibernate sorts by the id before sending. Everybody locks A first, and whoever arrives later just waits.

## Trade-offs

- **It only sorts what Hibernate sends at the end**: your own SQL, `SELECT ... FOR UPDATE` and deletions continue in the order of the code. See [locks in JPA](jpa-optimistic-and-pessimistic-locking).
- **Deadlocks may still happen**: in a system with several writers, also have a retry. See [deadlocks in PostgreSQL](/databases/database-concepts/postgresql-deadlocks-and-lock-ordering).
- **Sorting has a cost**: small, and it did not appear in my test.
- **Millions of records**: consider the import command of the database itself, such as `COPY`.

## Documentation Links

- [Hibernate ORM Configuration Properties — order_inserts / order_updates](https://docs.jboss.org/hibernate/orm/current/userguide/html_single/Hibernate_User_Guide.html#configurations-database-orderInserts) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
