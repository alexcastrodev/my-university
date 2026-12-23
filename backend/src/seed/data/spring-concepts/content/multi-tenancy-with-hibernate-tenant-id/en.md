---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A system sold to several companies usually runs only once, for all of them. It is called **multi-tenancy**, and each company is a *tenant*. The worst possible bug has a clear description: company A sees an invoice of company B.

If the separation depends on each developer remembering `WHERE tenant = ?`, one day somebody forgets. Hibernate can put this filter in by itself, with the annotation `@TenantId`.

This concept sets it up on Spring Boot 4.2 with PostgreSQL 18, and tests where it protects. It protected in seven situations, and leaked in two.

## Use Cases

- **A product sold to several companies**, with the same code for all.
- **Branches or stores** that must not see each other's data.
- **Adding a second customer** to a system that was born for only one.

## Deep Dive

### Three ways to separate

| | Isolation | Cost per customer | Changing a table |
|---|---|---|---|
| one **database** for each | the strongest | high | in each database |
| one **schema** for each | medium | medium | in each schema |
| one **column** in each table | depends on the code | almost zero | once |

With hundreds of small customers, the column is usually the only viable one. With five large ones, who demand separate backups, a database for each makes sense. Hibernate supports the three. This concept covers the column.

### The configuration

```java
@Entity
public class Invoice {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @TenantId
    private String tenant;

    private int amount;
}
```

And who the customer of the moment is:

```java
@Component
public class TenantResolver implements CurrentTenantIdentifierResolver<String>, HibernatePropertiesCustomizer {

    static final ThreadLocal<String> CURRENT = new ThreadLocal<>();

    public static String current() {
        String tenant = CURRENT.get();
        return tenant == null ? "none" : tenant;
    }

    @Override
    public String resolveCurrentTenantIdentifier() { return current(); }

    @Override
    public boolean validateExistingCurrentSessions() { return true; }

    @Override
    public void customize(Map<String, Object> properties) {
        properties.put(MultiTenancySettings.MULTI_TENANT_IDENTIFIER_RESOLVER, this);
    }
}
```

A filter fills in `CURRENT` at the start of the request and clears it in a `finally`. The value must come from the **login** (a claim of the token), and never from a header or parameter that the browser sends: otherwise, changing company is a matter of changing a text.

From then on, `findByCustomer("ana")` generates:

```sql
select ... from invoice i1_0 where i1_0.tenant = ? and i1_0.customer = ?
```

### What it protects

With two invoices of `acme` and one of `beta`:

| Logged in as `acme` | Result |
|---|---|
| `findAll()` | only the two of its own |
| `findById` with the id of `beta` | empty |
| `sum` in JPQL | 30, only its own |
| `update` in JPQL, without `where` | changed 2 rows; that of `beta` stayed intact |
| `deleteById` with the id of `beta` | no error, and nothing deleted |
| saving with `tenant = "beta"` | `assigned tenant id differs from current tenant id` |
| nobody logged in | empty list |

The last one is a choice made in the resolver: without a customer, it answers `"none"`, which does not exist. Failing by showing nothing is much better than failing by showing everything.

### Leak 1: native SQL

```java
@Query(value = "select sum(amount) from invoice", nativeQuery = true)
```

For `acme`, it answered **1,030**: 30 of its own and 1,000 of `beta`. Hibernate does not change SQL that you write. The same applies to `JdbcTemplate`, jOOQ, reports and scripts.

### Leak 2: the cache

```java
@Cacheable("total")
public Long total() { return invoices.total(); }
```

`acme` asked first, and it was 32. `beta` asked next and received **32**, the total of `acme`. The method has no parameter, so the key is the same for everybody. The customer needs to be part of it:

```java
@Cacheable("total")                                                          // leaks
@Cacheable(cacheNames = "total", key = "T(app.TenantResolver).current()")    // one entry per customer
```

With it, 32 and 1,000. Better still is to configure a `KeyGenerator` that always includes the customer, so as not to depend on memory again. The same goes for keys in Redis, names of files and topics.

### Two that surprise

**A background job loses the customer.** In an `@Async` method, `findAll()` returned 0 invoices, because `ThreadLocal` does not cross to the other thread. Pass the customer as a parameter, or copy it with a `TaskDecorator`. For a job that serves everybody, make a loop: one customer, one transaction.

**Changing customer in the middle of a transaction does nothing.** The Hibernate session is born with one, and stays with it. When I changed from `acme` to `beta` inside a `@Transactional` method, the second query brought the invoices of `acme` again. The order is: set the customer, and then open the transaction. Beware of `open-in-view`, which opens the session at the beginning of the request.

### The second barrier

Since native SQL passes through, put a barrier that does not depend on Java: the **row-level security** of PostgreSQL. The database itself refuses rows from another customer, even with a wrong query. See `postgresql-row-level-security`.

And write one test that sweeps everything: create data for two customers, log in as the first, call each endpoint, and check that the name of the second does not appear in any response.

### The index changes too

All queries now filter by customer, so the column goes **first** in the index. The last 20 rows of one customer, in a table with 2 million rows and 1,000 customers:

| Index | Time | Rows read and discarded |
|---|---|---|
| `(created)` | 11.9 ms | 19,104 |
| `(tenant, created)` | **0.06 ms** | 0 |

And unique fields become unique **per customer**: `UNIQUE (tenant, email)`.

## Trade-offs

- **One customer can disturb all the others.** A heavy report uses the CPU of everybody. Put a limit per customer on requests and on query time.
- **Restoring the backup of only one is laborious** with a column: the data is mixed. If the contract requires it, consider a separate database.
- **Deleting a customer** means deleting rows from all the tables. Keep a list of them, with a test that fails when a new table is not on it.
- **Your own support team needs to see everyone.** Make a separate access, with a record of who saw what, and not an `if` in the resolver.
- **Start with the column if you may have a second customer.** Adding it later, in a database already full, touches everything.

## Documentation Links

- [Hibernate ORM User Guide: Multitenancy](https://docs.hibernate.org/orm/7.1/userguide/html_single/) - doc
- [Hibernate: @TenantId](https://docs.jboss.org/hibernate/orm/7.1/javadocs/org/hibernate/annotations/TenantId.html) - doc
- [PostgreSQL 18: Row Security Policies](https://www.postgresql.org/docs/18/ddl-rowsecurity.html) - doc
- [AWS: SaaS Tenant Isolation Strategies](https://docs.aws.amazon.com/whitepapers/latest/saas-tenant-isolation-strategies/saas-tenant-isolation-strategies.html) - doc
- [Azure Architecture Center: storage and data in multitenant solutions](https://learn.microsoft.com/en-us/azure/architecture/guide/multitenant/approaches/storage-data) - doc
