---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Sometimes an application needs two databases: the stock is in one, and the users are in another. In Quarkus, each one is a **persistence unit**, with its own entities:

```properties
quarkus.datasource.db-kind=postgresql
quarkus.hibernate-orm.packages=shop.stock

quarkus.datasource.users.db-kind=postgresql
quarkus.hibernate-orm.users.datasource=users
quarkus.hibernate-orm.users.packages=shop.users
```

Reading from both works without any trouble. The surprise comes when the same method **writes** to both:

```text
SQLException: Failed to enlist. Check if a connection from another datasource
is already enlisted to the same transaction
```

This lesson shows how to configure it, and what to do about this error.

## Use Cases

- Reading from an old system during a migration.
- Separating data that belongs to different areas.
- Deciding whether two databases are really necessary.

## Deep Dive

I ran everything with Quarkus 4.0 and PostgreSQL 18.

### Using each one

```java
@Inject
EntityManager stock;

@Inject
@PersistenceUnit("users")          // io.quarkus.hibernate.orm.PersistenceUnit
EntityManager users;
```

Without a name, it is the default one. With `@PersistenceUnit`, it is the other. Be careful with the import: there is another annotation with the same name in Jakarta.

The entities are divided by package. If you ask the wrong unit:

```text
UnknownEntityException: Could not resolve root entity 'Product'
```

The entity exists, but in the other one. Check the `packages` line.

### Writing to both

```java
@Transactional
void register(Product product, Client client) {
    stock.persist(product);
    users.persist(client);         // another database
}
```

A normal transaction belongs to a single database. Quarkus noticed the second and **refused**, and nothing was saved in either of the two. It is the right choice: otherwise one could be saved without the other.

If you really need both together, turn on XA, which is a transaction with two steps:

```properties
quarkus.datasource.jdbc.transactions=xa
quarkus.datasource.users.jdbc.transactions=xa
```

In my first attempt it still failed, now in the commit. PostgreSQL comes with this feature turned off:

```text
max_prepared_transactions = 20      # the default is 0
```

After this, the two were saved together.

### The `import.sql` runs in both

In the tests, Quarkus ran my `import.sql` in the **two** databases, and complained that the `product` table did not exist in the users one. Say who does not want it:

```properties
quarkus.hibernate-orm.users.sql-load-script=no-file
```

## Trade-offs

- **Avoid XA if you can**: it is slower, and if the application dies in the middle, somebody needs to solve the pending transactions. An alternative is to save in one and announce to the other: see the [outbox pattern](/system-design/system-design-concepts/outbox-pattern).
- **There is no join between databases**: you search in one, and then in the other.
- **Everything doubles**: connections, migrations, backup, monitoring.
- **Two schemas of the same database may be enough**: they separate the data, and a normal transaction works.

## Documentation Links

- [Hibernate ORM guide — Quarkus](https://quarkus.io/guides/hibernate-orm) — source guide covering named persistence units, `quarkus.hibernate-orm."name".*` properties, `@PersistenceUnit`, and `@PersistenceUnitExtension`.
