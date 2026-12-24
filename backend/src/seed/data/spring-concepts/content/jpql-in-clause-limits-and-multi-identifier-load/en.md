---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

This query works on your machine, in the tests, and for years in production:

```java
em.createQuery("select b from Book b where b.id in :ids", Book.class)
    .setParameter("ids", ids)
    .getResultList();
```

Until the day the list grows. On PostgreSQL:

| Ids in the list | Result |
|---|---|
| 65,535 | Works |
| 65,536 | **`PreparedStatement can have at most 65,535 parameters`** |

Each id becomes a `?` in the query, and the number of `?` has a limit. On Oracle the limit of the list was 1,000 for decades.

This lesson shows how to search for many at once without depending on this limit.

## Use Cases

- Loading records from ids that came from another system.
- Reports with many filters.
- Any list whose size depends on the user.

## Deep Dive

I ran this with Hibernate 7.4 and PostgreSQL 18, in a table with 70,000 books. The times are the best of 5 runs.

### By the primary key: `findMultiple`

```java
List<Book> books = em.unwrap(Session.class).findMultiple(Book.class, ids);
```

| | 65,535 ids | 70,000 ids |
|---|---|---|
| `in :ids` | 124 ms | Error |
| `findMultiple` | **54 ms** | **54 ms** |

On PostgreSQL, Hibernate sends the whole list as a **single** parameter, an array. That is why there is no limit, and it is faster.

Two details about the answer:

- It comes in the **same order** as the ids that you asked for.
- An id that does not exist comes as `null` in the list. Do not forget to handle it.

In old code you will see `byMultipleIds(...).multiLoad(ids)`. It does the same, but it is deprecated.

### By another column: divide it into parts

```java
List<Book> books = isbns.stream()
    .gather(Gatherers.windowFixed(10_000))
    .flatMap(part -> em.createQuery("select b from Book b where b.isbn in :isbns", Book.class)
        .setParameter("isbns", part)
        .getResultStream())
    .toList();
```

I measured with 70,000 ids:

| Size of each part | Queries | Time |
|---|---|---|
| 1,000 | 70 | 454 ms |
| 10,000 | 7 | **133 ms** |

Parts that are too small are expensive: there are more trips to the database, and before each query Hibernate checks all the objects already loaded.

### If the ids came from the database, do not bring them

The best solution is often not to have the list. Instead of searching for the ids and sending them back:

```java
select b from Book b
where b.id in (select i.book.id from OrderItem i where i.order.id = :orderId)
```

It is one query, without any limit.

### The empty list

| Query | With an empty list |
|---|---|
| `in :ids` | Returns nothing |
| `not in :ids` | Returns **everything**: the 70,000 |

The second makes sense, but it surprises: a filter "except these" with nobody in it does not filter.

## Trade-offs

- **`findMultiple` is from Hibernate**: it is not in the JPA standard. If you change the provider, you will have to change it.
- **Loading 70,000 objects takes memory**: if you only need the names, search only for the names. If you are going to process everything, do it in pages.
- **Limit what comes from outside**: a list sent by the user needs a maximum size, for safety too.
- **The other databases**: I only measured PostgreSQL. Each one has its limit.

## Documentation Links

- [Hibernate ORM User Guide — Natural Id and Multiple Identifier Loading](https://docs.jboss.org/hibernate/orm/current/userguide/html_single/Hibernate_User_Guide.html#pc-loading) — doc
- [Hibernate ORM API — MultiIdentifierLoadAccess](https://docs.jboss.org/hibernate/orm/current/javadocs/org/hibernate/MultiIdentifierLoadAccess.html) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
