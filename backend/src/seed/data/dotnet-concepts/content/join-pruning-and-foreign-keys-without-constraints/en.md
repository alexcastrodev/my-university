---
version: 1.1
updatedAt: 2026-12-25
---
## Objective

A table with 2 orders. The second belongs to customer 99, who does not exist. The database had no foreign key to prevent it. I ran the same code on two versions:

| Query | EF Core 10 | EF Core 11 |
|---|---|---|
| Count the orders | 2 | 2 |
| Orders with `Include(o => o.Customer)` | 1 | 1 |
| Join with customers, but return only the order | **1** | **2** |

The third answer changed with the upgrade, and without an error. And in both versions the count says 2, while the `Include` shows 1.

An order without its customer is called an **orphan**. It is like a luggage tag with the name of a passenger who is not on the list. This lesson explains the difference, and what to do.

## Use Cases

- Going from EF Core 10 to 11 with an old database.
- Using a table that comes from an import or from another system.
- Understanding why the total does not match the list.

## Deep Dive

I ran it on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### What changed in version 11

This query joins two tables, but uses only one:

```csharp
var orders = db.Orders
    .Join(db.Customers, o => o.CustomerId, c => c.Id, (o, c) => new { o, c })
    .Select(x => x.o);
```

The SQL of each version:

```sql
-- EF Core 10
SELECT o."Id", o."CustomerId", o."Total"
FROM "Orders" AS o
INNER JOIN "Customers" AS c ON o."CustomerId" = c."Id"

-- EF Core 11
SELECT o."Id", o."CustomerId", o."Total"
FROM "Orders" AS o
```

EF Core 11 saw that nothing from `Customers` was used, and removed the join. The database works less. It is a good change, **if every order has a customer**. An `INNER JOIN` also throws away the orphans, and without it they appear.

EF Core does not look at the data to know. It trusts your model, which says that the customer is required.

### Look for the orphans before upgrading

```csharp
var orphans = await db.Orders
    .Where(o => !db.Customers.Any(c => c.Id == o.CustomerId))
    .Select(o => o.Id)
    .ToListAsync();
```

Do it for each relationship that does not have a foreign key in the database. If the list is empty, nothing changes for you.

### The best fix: let the database take care

Correct the orphans, and create the foreign key. If you cannot correct the old ones now, PostgreSQL has a middle way:

```sql
ALTER TABLE "Orders" ADD CONSTRAINT "FK_Orders_Customers_CustomerId"
    FOREIGN KEY ("CustomerId") REFERENCES "Customers" ("Id") NOT VALID;
```

`NOT VALID` accepts the old orphans, and refuses new ones. I tested both. After cleaning up, run `VALIDATE CONSTRAINT`.

### When orphans are normal

In imported data, the order may arrive before the customer. In EF Core 11, say this in the model:

```csharp
modelBuilder.Entity<Order>()
    .HasOne(o => o.Customer)
    .WithMany()
    .HasForeignKey(o => o.CustomerId)
    .IsConstrained(false);
```

With it, the answers changed:

| Query | Common model | With `IsConstrained(false)` |
|---|---|---|
| Orders with `Include` | 1 | **2**, one with `Customer` null |
| Join, returning only the order | 2 | 1 |

Now the `Include` hides nothing. But your code needs to deal with a null `Customer`, although the class says that it never is.

There is another method with a similar name, `ExcludeForeignKeyFromMigrations()`. It only avoids **creating** the key in the migration. The model keeps trusting that it exists, and the answers were the same as those of the common model. Use it only when someone else creates the key in the database.

## Trade-offs

- **A foreign key makes each writing do one more check.** In return, all your queries agree with each other.
- **`IsConstrained` does not exist in EF Core 10.** There, clean the orphans or do the join by hand.
- **Put an orphan in your test data** if the real database has them. It is the only way to see the difference before production.

## Documentation Links

- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
- [Foreign and principal keys in relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships/foreign-and-principal-keys) (doc)
- [Relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships) (doc)
- [Breaking changes in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/breaking-changes) (doc)
