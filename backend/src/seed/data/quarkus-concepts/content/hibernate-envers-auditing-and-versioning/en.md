---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"This product cost 10 yesterday. Who changed it?" With **Envers**, the answer is in the database. You add the `quarkus-hibernate-envers` extension and one annotation:

```java
@Entity
@Audited
public class Product {
    @Id @GeneratedValue Long id;
    String name;
    int price;

    @NotAudited String note;      // changes here do not matter
}
```

I created a product, changed the price and deleted it. This was kept, in a separate table:

| Revision | What happened | Price |
|---|---|---|
| 1 | Created | 10 |
| 2 | Changed | 12 |
| 3 | Deleted | (empty) |

This lesson shows how to consult the history, and which changes **do not** enter it.

## Use Cases

- Knowing who changed something, and when.
- Showing an old version of a contract or of a price.
- Rules that require you to keep the history.

## Deep Dive

I ran everything with Quarkus 4.0 and PostgreSQL 18.

### Consulting

```java
AuditReader history = AuditReaderFactory.get(em);

history.getRevisions(Product.class, id);           // [1, 2, 3]
history.find(Product.class, id, 1).price;          // 10, as it was at the beginning
```

### What does not enter the history

Between revisions 2 and 3, I did one more thing:

```java
em.createQuery("update Product set price = 99 where id = :id")
```

The price became 99, and the history **knows nothing about it**. Envers watches the objects that change, and an `update` in JPQL goes straight to the database.

| Change | Is it kept? |
|---|---|
| `product.price = 12` in a transaction | Yes |
| Only a `@NotAudited` field | No, on purpose |
| `update` or `delete` in JPQL or in SQL | **No** |
| Another program, directly in the database | **No** |

If the history is a legal requirement, consider a trigger in the database, which sees everything.

### Who did it

By default, only the number and the time are kept. To keep the user, create your own revision:

```java
@Entity
@RevisionEntity(WhoListener.class)
public class Revision {
    @Id @GeneratedValue @RevisionNumber int id;
    @RevisionTimestamp long timestamp;
    String username;
}

public class WhoListener implements RevisionListener {
    public void newRevision(Object revision) {
        ((Revision) revision).username = currentUser();
    }
}
```

### Keeping the last values when deleting

When deleting, the fields were empty. To keep them:

```properties
quarkus.hibernate-orm.unsupported-properties."org.hibernate.envers.store_data_at_delete"=true
```

I did not run this option. Quarkus calls it "unsupported" because it does not test each property of Hibernate.

## Trade-offs

- **Writing gets slower**: inserting 4,000 records took 408 ms with auditing, and 150 without. Audit only what matters.
- **The table only grows**: nobody cleans it. Decide for how long to keep it.
- **Two tables in the migrations**: a new column needs to go to `Product` and to `Product_AUD`.
- **Personal data stays there**: deleting a customer does not delete the history. Remember this if somebody asks you to erase their data.

## Documentation Links

- [Using Hibernate ORM and Jakarta Persistence — Envers section](https://quarkus.io/guides/hibernate-orm) — Quarkus guide covering the `quarkus-hibernate-envers` extension and `@Audited`.
- [Hibernate Envers](https://hibernate.org/orm/envers/) — official Hibernate Envers overview, `@Audited` usage, and `AuditReader` capabilities.
