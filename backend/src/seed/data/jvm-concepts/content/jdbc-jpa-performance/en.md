---
version: 1.1
updatedAt: 2026-12-23
---
## Objective

Understand two of the most common ways database access silently costs more than it should from Java: prepared statements that never get pooled, and JPA relationships that fetch related entities one query at a time instead of together.

## Use Cases

- Explaining why the first call to a given SQL statement on a fresh connection is slower than the hundredth, and why that's expected, not a bug.
- Diagnosing why fetching one entity in JPA silently triggers dozens or hundreds of extra queries.
- Deciding whether a JPA relationship should be lazy, eager, or fetched explicitly with a `JOIN` in a query.

## Deep Dive

### Prepared statements only pay off when they're pooled

A `PreparedStatement`'s advantage over a plain `Statement` is that the database can reuse what it already knows about a statement's execution plan — but that reuse only happens if the *same* prepared statement object is reused, not recreated every call. Statement pooling happens **per connection**: if two threads pull two different connections from the pool, each connection ends up with its own separate pool of prepared statements, even for the identical SQL. That has two direct consequences: the size of the connection pool affects how often a query hits a "cold," not-yet-pooled statement on a given connection, and each pooled statement consumes heap space on its connection — a bigger connection pool means more memory tied up in cached statement metadata, which is a real cost against GC time, not just a number to maximize blindly.

### JPA's lazy/eager choice, and why eager does not guarantee a `JOIN`

JPA reads data three ways: `entityManager.find()`, a JPQL query, or navigating a relationship from an already-loaded entity. Relationship fields can be marked `@Basic(fetch = FetchType.LAZY)` (skip loading it until the getter is actually called — worth it for large `@Lob` columns) or `FetchType.EAGER` (load it immediately alongside the owning entity, which is already the default for `@OneToOne`/`@ManyToOne`).

The part that surprises people: `EAGER` says **when** to load, and not **how**. Whether there will be a `JOIN` depends on how you ask for the entity:

```java
@OneToMany(mappedBy = "stock", fetch = FetchType.EAGER)
private Collection<StockOptionPriceImpl> optionsPrices;
```

| How the 100 stocks were read (Hibernate 7.4) | Queries |
|---|---|
| `find(Stock.class, id)`, one by one | 100, each one **with** a `JOIN` |
| JPQL `from Stock` | **101**: 1 for the stocks, 1 more for each |
| JPQL `from Stock s left join fetch s.prices` | **1** |

With `find()`, Hibernate knows everything it needs before writing the SQL, and uses a `JOIN`. With JPQL, it runs the query that **you** wrote, which does not mention the prices, and only then finds out that it owes them: one more query per stock. This is the classic **N+1 query problem**. (It is common to read that `EAGER` never generates a `JOIN`. With today's Hibernate, this only holds for JPQL.)

And `EAGER` cannot be turned off: every query that returns `Stock` entities pays for the prices, even when the screen only shows the symbol. So leave the relationships as `LAZY`, and ask for what you need in each query, with `join fetch` or an entity graph. See `jpa-fetching-n-plus-one-entity-graphs-and-open-in-view`.

## Trade-offs

- **`FetchType.LAZY` is a hint, not a guarantee** — the JPA provider is free to load the data eagerly anyway; don't assume a lazy annotation is load-bearing without checking what the provider actually does.
- **A too-small connection pool re-pays the "cold statement" cost constantly; a too-large one wastes heap on cached statement metadata across connections that barely get used** — this is a genuine two-sided tuning problem, not a "bigger is always safer" one.
- **The N+1 problem is invisible in the code.** The code that walks through `stock.getOptionsPrices()` looks the same whether it costs one query or a hundred. To catch it, look at the generated SQL or at the statistics of Hibernate, and not only at the code:

  ```java
  for (Stock s : stocks) {           // 1 query to load `stocks`
      s.getOptionsPrices().size();    // LAZY: +1 query PER stock, here
  }
  ```

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 11 "Database Performance Best Practices", pp. 329-361 — book
- [Jakarta Persistence Specification](https://jakarta.ee/specifications/persistence/) — doc
- [PreparedStatement — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.sql/java/sql/PreparedStatement.html) — doc
