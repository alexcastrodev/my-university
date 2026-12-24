---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In Quarkus, this is all the configuration that you need to have a database in development:

```properties
quarkus.datasource.db-kind=postgresql
```

There is no address and no password. When you start the application or the tests, Quarkus notices that they are missing, starts a **container** with PostgreSQL, and connects to it. This is **Dev Services**.

```java
@QuarkusTest
class ProductTest {
    @Inject ProductService products;

    @Test
    void hasTheFirstProduct() {
        assertEquals(1, products.count());
    }
}
```

This test ran with a real PostgreSQL 18.7. The whole run, with two databases, took 7 seconds, with the image already downloaded.

## Use Cases

- A new person in the team, who runs the project on the first day.
- Tests with a real database, instead of an imitation in memory.
- Trying Kafka or Redis without installing anything.

## Deep Dive

I ran this with Quarkus 4.0. You need Docker or Podman running on the machine.

### The rule

| Is there an address in the configuration? | What happens |
|---|---|
| No | Quarkus starts a container |
| Yes | Quarkus uses yours, and starts nothing |

It is only for development and tests. In production, without the address, the application does not start:

```text
Datasource '<default>' was deactivated automatically because its URL is not set.
To activate the datasource, set configuration property 'quarkus.datasource.jdbc.url'.
```

### The line that turns it off

Here is the most common mistake:

```properties
# wrong: valid for everybody, so there is no more Dev Services
quarkus.datasource.jdbc.url=jdbc:postgresql://db.company.com/shop

# right: only in production
%prod.quarkus.datasource.jdbc.url=jdbc:postgresql://db.company.com/shop
```

With the first one, your tests start to use the **production** database.

### Choosing the version

Use the same one as production:

```properties
quarkus.datasource.devservices.image-name=postgres:18
```

### Extensions and initial data

If the database needs something before the tables, such as an extension:

```properties
quarkus.datasource.devservices.init-script-path=db/init.sql
```

For test data, use [`import.sql`](schema-management-dev-mode-vs-production-mode).

### Turning it off

```properties
# only the database
quarkus.datasource.devservices.enabled=false
# everything
quarkus.devservices.enabled=false
```

## Trade-offs

- **The first time is slow**: it needs to download the image. In the CI, keep the images in cache.
- **The data disappears**: when you stop, the container is removed. This is good for tests. To keep it, use your own database in development.
- **It needs Docker in the CI too**: check whether your environment allows it.
- **Similar, but not the same as production**: it starts empty and small. An index that is missing does not appear with 10 rows.

## Documentation Links

- [Dev Services guide — Quarkus](https://quarkus.io/guides/dev-services) — doc
