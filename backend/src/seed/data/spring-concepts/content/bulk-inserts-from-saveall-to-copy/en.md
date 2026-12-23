---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Importing a spreadsheet with 500,000 products using `repository.save()` takes minutes or hours. The same database receives the same rows in less than half a second.

The difference is almost all in the number of trips to the database. This concept measures six ways of inserting with Spring Boot 4.2 and PostgreSQL 18, from the slowest to the fastest, and shows why turning on the batch in Hibernate sometimes changes nothing.

## Use Cases

- **Importing a file** from a customer or a supplier.
- **Synchronizing** with another system once a day.
- **Recording events** that arrive by the thousands.
- **Preparing data** for a load test.

## Deep Dive

### Six ways, the same table

| Way | Rows per second |
|---|---|
| `save()` in a loop, one transaction each | 1,300 |
| `saveAll()`, id by `IDENTITY` | 13,400 |
| `saveAll()`, id by `SEQUENCE`, batch on | 129,000 |
| `JdbcTemplate.batchUpdate` | 231,000 |
| `INSERT ... SELECT unnest(...)` | 807,000 |
| `COPY` | **1,240,000** |

The database was on the same machine, where a trip costs almost nothing. **On a real network, the first ones get much worse**: with 1 ms per trip, 20,000 separate inserts are 20 seconds of waiting alone. The last ones make a handful of trips, and hardly notice.

### First: a single transaction

In the loop of `save()`, each row is a transaction, and each `COMMIT` waits for the disk. Putting it all in one, which is what `saveAll()` does, already gave 10 times more. It costs one `@Transactional`.

### The batch that does not turn on

The configuration that everyone recommends:

```properties
spring.jpa.properties.hibernate.jdbc.batch_size=50
spring.jpa.properties.hibernate.order_inserts=true
spring.datasource.url=jdbc:postgresql://db/shop?reWriteBatchedInserts=true
```

I turned it on and measured before and after:

| | Before | After |
|---|---|---|
| id by `IDENTITY` | 13,400 | 17,700 |
| id by `SEQUENCE` | 19,600 | **128,700** |

With `IDENTITY`, it is the database that invents the id at the moment of the insert. Hibernate needs to know it to keep the entity, so it sends the rows one at a time and **ignores the batch, without warning**. With a sequence, it asks for 50 numbers at once and sends everything together:

```java
@Id
@GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "item_seq")
@SequenceGenerator(name = "item_seq", sequenceName = "item_seq", allocationSize = 50)
private Long id;
```

`allocationSize` must be equal to the `INCREMENT BY` of the sequence in the database. And `reWriteBatchedInserts` makes the driver join the rows into a single `INSERT` with many `VALUES`.

### Without entities

An import does not need change tracking or cascade. `JdbcTemplate` goes straight to the point:

```java
jdbc.batchUpdate("insert into item(name, price) values (?, ?)", items, 1000, (ps, item) -> {
    ps.setString(1, item.name());
    ps.setInt(2, item.price());
});
```

### Arrays: fast, and accepting repeated ones

A statement with two parameters, no matter how many rows:

```sql
INSERT INTO item (name, price)
SELECT * FROM unnest(?::text[], ?::int[])
ON CONFLICT (name) DO UPDATE SET price = excluded.price;
```

It is my favorite for the everyday: almost as fast as `COPY`, and accepts `ON CONFLICT`, so running the import twice does not duplicate anything. Only remove the repeated names from the batch first: two equal ones in the same command give `ON CONFLICT DO UPDATE command cannot affect row a second time`.

### COPY

```java
try (var connection = dataSource.getConnection(); var reader = Files.newBufferedReader(file)) {
    connection.unwrap(PGConnection.class).getCopyAPI()
            .copyIn("COPY item (name, price) FROM STDIN WITH (FORMAT csv, HEADER)", reader);
}
```

500,000 rows in 0.4 s. The file goes straight from the disk to the database, without becoming an object. The price: by default it is all or nothing, and a wrong row on line 400,000 cancels everything. Since PostgreSQL 17, `ON_ERROR ignore` skips the rows in which a value does not fit the type, and says how many there were. A repeated key continues to cancel everything, because there is no `ON CONFLICT`.

The usual solution is a **staging table**: `COPY` to a simple table, with everything as text and without constraints, and then an `INSERT ... SELECT` that validates, converts and separates the bad rows, to show to the user.

### Do not run out of memory

`saveAll()` with 500,000 entities keeps all of them in memory until the end. Read the file piece by piece, and record every few thousand. With JPA, call `flush()` and `clear()` in each piece.

And accept that it may stop in the middle. Record how far you got, or make it safe to repeat. If it becomes too much, that is what Spring Batch is for: see `spring-batch-database-item-writers`.

### What slows down on the other side

- **Each index** is updated on every row. On an initial load, create the indexes afterwards.
- **Triggers and foreign keys** also run for each row.
- **`ANALYZE` at the end.** Without it, the database still thinks that the table is empty, and chooses bad plans.

## Trade-offs

- **Up to some hundreds of rows, `saveAll()` is enough.** The rest is for when the time bothers you.
- **Going around JPA goes around the rules of the entity**: validation, `@PrePersist`, auditing. Repeat what matters in SQL.
- **A giant transaction holds locks and delays the cleaning** of the database. For millions of rows in a table in use, prefer several of about 10,000.
- **Changing from `IDENTITY` to `SEQUENCE` requires a migration.** In PostgreSQL, the `IDENTITY` column already has a sequence behind it, so it is possible to use it and only change the increment.
- **My numbers are from a narrow table, without indexes.** With yours, they will be lower. The order between them should be the same.

## Documentation Links

- [PostgreSQL 18: Populating a Database](https://www.postgresql.org/docs/18/populate.html) - doc
- [Hibernate ORM User Guide: Batching](https://docs.hibernate.org/orm/7.1/userguide/html_single/) - doc
- [PostgreSQL JDBC driver: connection parameters](https://jdbc.postgresql.org/documentation/use/) - doc
