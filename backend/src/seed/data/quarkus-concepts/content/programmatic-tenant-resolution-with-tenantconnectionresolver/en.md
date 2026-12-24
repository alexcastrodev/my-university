---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When [each company has its own database](multitenancy-strategies-schema-database-and-discriminator), the normal thing is to write each address in the configuration. But if a company arrives every week, it means a new deploy every week.

With `TenantConnectionResolver`, you give the connection **at the moment** in which the company appears:

```java
@PersistenceUnitExtension
@ApplicationScoped
public class TenantConnections implements TenantConnectionResolver {

    @Inject CompanyRepository companies;

    @Override
    public ConnectionProvider resolve(String tenant) {
        Company company = companies.find(tenant)
            .orElseThrow(() -> new IllegalArgumentException("unknown tenant " + tenant));
        return new PoolProvider(createPool(company));
    }
}
```

I used two companies, three times each:

| | Total |
|---|---|
| Uses | 6 |
| Calls to `resolve` for them | **2** |
| Connection pools created | 2 |

Quarkus calls it once for each company and **keeps** the answer. You do not need to do this cache.

## Use Cases

- New companies without a deploy.
- Each company on a different server.
- Passwords that are in a vault, and not in the configuration file.

## Deep Dive

I ran everything with Quarkus 4.0 and PostgreSQL 18, with `quarkus.hibernate-orm.multitenant=DATABASE`.

### The two questions

| Class | Question | When |
|---|---|---|
| `TenantResolver` | Which is the company of this request? | Every request |
| `TenantConnectionResolver` | How do I connect to its database? | The first time of each one |

You need both.

### Creating the pool

```java
AgroalDataSource createPool(Company company) {
    var config = new AgroalDataSourceConfigurationSupplier()
        .connectionPoolConfiguration(pool -> pool
            .maxSize(5)
            .connectionFactoryConfiguration(factory -> factory
                .jdbcUrl(company.url())
                .principal(new NamePrincipal(company.user()))
                .credential(new SimplePassword(company.password()))));
    try {
        return AgroalDataSource.from(config);
    } catch (SQLException e) {
        throw new IllegalStateException("could not create the pool", e);
    }
}
```

Agroal already comes with Quarkus. What is left is a small class that delivers the connections:

```java
class PoolProvider implements ConnectionProvider {
    private final AgroalDataSource pool;
    PoolProvider(AgroalDataSource pool) { this.pool = pool; }

    public Connection getConnection() throws SQLException { return pool.getConnection(); }
    public void closeConnection(Connection c) throws SQLException { c.close(); }
    public boolean supportsAggressiveRelease() { return true; }
    public boolean isUnwrappableAs(Class<?> type) { return false; }
    public <T> T unwrap(Class<T> type) { throw new UnsupportedOperationException(); }
}
```

`closeConnection` does not really close it: it gives the connection back to the pool.

### An unknown company

Refuse it. If you create a connection with whatever arrives, somebody can invent names and fill your memory with pools. With my check, the answer was `unknown tenant zoe`.

### Do the calculation of connections

```text
companies × size of the pool × copies of the application
   100    ×         5         ×          3              = 1,500 connections
```

If the databases are on the same PostgreSQL server, the default limit is 100. Use small pools, or a connection gatherer such as PgBouncer.

## Trade-offs

- **The answer is kept until the application ends**: if the password of a company changes, the old pool continues. Plan for a restart, or have your own class exchange the pool inside.
- **The error appears late**: a wrong address is only discovered when that company enters. Test the connection when registering it.
- **The migrations are yours**: Flyway at startup does not know the new companies. Run it when registering each one.
- **If they are few and fixed, do not use this**: declaring them in the configuration is simpler, and Quarkus checks everything when starting.

## Documentation Links

- [Using Hibernate ORM and Jakarta Persistence — Programmatically Resolving Tenant Connections](https://quarkus.io/guides/hibernate-orm) — Quarkus guide covering `TenantConnectionResolver` and its `resolve(String tenantId)` method.

