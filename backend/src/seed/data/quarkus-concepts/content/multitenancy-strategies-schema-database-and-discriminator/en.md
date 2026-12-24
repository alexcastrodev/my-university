---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Your system serves several companies, and one can never see the data of the other. Each company is a **tenant**. Quarkus has three ways of separating:

| Strategy | Each company has | Isolation |
|---|---|---|
| `DISCRIMINATOR` | A column in the same table | Weak |
| `SCHEMA` | Its own tables, in the same database | Medium |
| `DATABASE` | Its own database | Strong |

The first one is the simplest, and has a hole. Bob asked for his orders in two ways:

| Query of Bob | Result |
|---|---|
| JPQL | `[pen]`: only his |
| Native SQL | **`[book, pen]`**: Ana's too |

This lesson shows how to use each one, and where to be careful.

## Use Cases

- A system sold to several companies.
- Choosing how to separate the data, before starting.
- Reviewing an existing system, looking for leaks.

## Deep Dive

I ran everything with Quarkus 4.0 and PostgreSQL 18.

### Who is the company now?

In all three, you answer this question in a class:

```java
@PersistenceUnitExtension
@RequestScoped
public class CurrentTenant implements TenantResolver {
    @Inject SecurityIdentity user;

    public String getDefaultTenantId() { return "nobody"; }
    public String resolveTenantId()    { return user.getAttribute("company"); }
}
```

Take the company from the **login**, and never from a parameter that the user can change. If the method returns `null`, Hibernate refuses the operation, which is good.

### `DISCRIMINATOR`: a column

```properties
quarkus.hibernate-orm.multitenant=DISCRIMINATOR
```

```java
@Entity
public class Orders {
    @Id @GeneratedValue Long id;
    @TenantId String tenant;       // Hibernate fills it in and filters by it
    String item;
}
```

What I tested, as Bob:

| Attempt | Result |
|---|---|
| Listing in JPQL | Only his |
| `em.find` with the id of an order of Ana | `null` |
| `update` in JPQL, without `where` | Changed only his |
| Saving with the company of Ana | Refused |
| Native SQL, reading | **Saw everything** |
| Native SQL, `update` | **Changed those of both** |

Hibernate only adds the filter to what it writes itself. If you use this strategy with PostgreSQL, also turn on **Row Level Security**: then it is the database that filters, even with native SQL. See [Row Level Security in PostgreSQL](/databases/database-concepts/postgresql-row-level-security).

### `SCHEMA`: separate tables

```properties
quarkus.hibernate-orm.multitenant=SCHEMA
quarkus.hibernate-orm.schema-management.strategy=none
quarkus.flyway.schemas=ana,bob
quarkus.flyway.migrate-at-start=true
```

Native SQL also respected the separation: `select item from orders` as Bob gave only his. It only saw Ana's when I wrote `ana.orders`.

With a company that does not exist, the answer was `relation "orders" does not exist`.

### `DATABASE`: separate databases

Each company has its own database. If they are few and fixed, declare each one in the configuration. If a new company arrives every week, see [how to connect while it is running](programmatic-tenant-resolution-with-tenantconnectionresolver).

### Which one to choose

- **Many small companies**: `DISCRIMINATOR` with Row Level Security.
- **Dozens of companies**: `SCHEMA`.
- **Few and large, or with a contract that requires separation**: `DATABASE`.

## Trade-offs

- **The more separated, the more work**: with 200 schemas, each migration runs 200 times.
- **Backup of a single company**: easy with `DATABASE`, and hard with `DISCRIMINATOR`.
- **One company may slow down the others**: only `DATABASE`, on another server, prevents it.
- **Have a test for this**: create two companies, and check that one does not see the other in **each** query. It is the most expensive mistake of this type of system.

## Documentation Links

- [Using Hibernate ORM and Jakarta Persistence — Multitenancy section](https://quarkus.io/guides/hibernate-orm) — Quarkus guide covering `quarkus.hibernate-orm.multitenant`, the SCHEMA/DATABASE/DISCRIMINATOR approaches, and `TenantResolver`.
