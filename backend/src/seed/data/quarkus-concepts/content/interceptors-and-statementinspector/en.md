---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Hibernate writes the SQL for you, and this hides problems. With a `StatementInspector`, you see each command before it goes to the database:

```java
@PersistenceUnitExtension
@ApplicationScoped
public class SqlCounter implements StatementInspector {
    static final AtomicInteger count = new AtomicInteger();

    @Override
    public String inspect(String sql) {
        count.incrementAndGet();
        return "/* shop */ " + sql;
    }
}
```

I listed 20 orders and the name of the customer of each one:

| | Commands |
|---|---|
| `from Orders` | 3 |
| `from Orders o join fetch o.client` | **1** |

Now this number can become a test. And there is a second tool, the `Interceptor`, which sees the **objects** before they are saved.

## Use Cases

- Preventing the number of queries of a screen from growing without anybody noticing.
- Discovering which application sent a slow query.
- Filling in `changedBy` in all the tables.

## Deep Dive

I ran everything with Quarkus 4.0 and PostgreSQL 18. In both, just creating the class with `@PersistenceUnitExtension` is enough: there is nothing to configure.

### A test for the number of queries

```java
@QuarkusTest
class OrderListTest {
    @Test
    void makesOnlyOneQuery() {
        SqlCounter.count.set(0);
        orders.listWithClients();
        assertEquals(1, SqlCounter.count.get());
    }
}
```

Why 3, and not 21, in the first example? Quarkus already searches in groups of 16: one query for the orders, and two for the 20 customers.

### A comment in the SQL

The text that you return is what goes to the database. I looked in PostgreSQL, and the comment was there:

```sql
/* shop */ select ...
```

When a slow query appears in the monitoring, you already know who sent it. Do not put in the comment anything typed by the user.

### `Interceptor`: filling in fields

```java
@PersistenceUnitExtension
@ApplicationScoped
public class ChangedBy implements Interceptor {

    @Override
    public boolean onPersist(Object entity, Object id, Object[] state, String[] names, Type[] types) {
        return fill(state, names);
    }

    @Override
    public boolean onFlushDirty(Object entity, Object id, Object[] state, Object[] previous,
                                String[] names, Type[] types) {
        return fill(state, names);
    }

    private boolean fill(Object[] state, String[] names) {
        int i = Arrays.asList(names).indexOf("changedBy");
        if (i < 0) return false;
        state[i] = currentUser();
        return true;                    // "I changed something"
    }
}
```

It worked when creating and when changing. But, as in [Envers](hibernate-envers-auditing-and-versioning), an `update` in JPQL does **not** go through it:

| Change | `changedBy` |
|---|---|
| Created | `ana` |
| Changed in the object | `ana` |
| `update` in JPQL | Not filled in |

### Before using an `Interceptor`

For simple cases, JPA already has something easier to read:

```java
@PrePersist @PreUpdate
void fill() { changedBy = currentUser(); }
```

And for dates, `@CreationTimestamp` and `@UpdateTimestamp` from Hibernate solve it.

## Trade-offs

- **They run in every command**: do nothing slow in them, such as calling another service.
- **A single instance for everybody**: with `@ApplicationScoped`, several threads use it at the same time. Do not keep common variables. With `@Dependent`, each session has its own.
- **Do not rewrite the SQL**: exchanging pieces of the text works today, and breaks when Hibernate changes the way it writes.
- **It is invisible**: whoever reads the service does not know that a field is filled in elsewhere. Use it only for what is really valid for everything.

## Documentation Links

- [Using Hibernate ORM and Jakarta Persistence — Interceptors and Statement Inspectors](https://quarkus.io/guides/hibernate-orm) — Quarkus guide covering the `Interceptor` and `StatementInspector` extension points and the `@PersistenceUnitExtension` registration pattern.
