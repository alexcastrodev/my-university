---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

```csharp
db.Remove(customer);
await db.SaveChangesAsync();
```

One customer. I counted the lines before and after:

| Table | Before | After |
|---|---|---|
| Orders | 1,000 | 995 |
| Items of the orders | 10,000 | 9,950 |
| Payments | 10,000 | 9,950 |

105 lines went together, without a question. It is like taking a box from the bottom of the pile: what was on top falls.

This was not an error: it was what my code asked for, without my noticing. This lesson shows where this decision is made.

## Use Cases

- Linking orders to customers, and products to categories.
- Deciding what happens when you delete something that others use.
- Understanding the error "violates foreign key constraint".

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### One customer, many orders

```csharp
public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public List<Order> Orders { get; set; } = [];
}

public class Order
{
    public int Id { get; set; }

    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;

    public int? SellerId { get; set; }
    public Seller? Seller { get; set; }
}
```

- `CustomerId` is the column in the database;
- `Customer` and `Orders` are the shortcuts to navigate in C#.

You do not need to configure anything: EF Core recognizes it by the names, and also creates an index.

### The question mark that decides

| In the code | Meaning | When deleting the parent |
|---|---|---|
| `int CustomerId` | Every order **has** a customer | The orders are **deleted together** |
| `int? SellerId` | An order **may not have** a seller | The order stays, without a seller |

The first one is the default of EF Core for everything that is required.

### The optional one that gave an error

I tried to delete a seller with two orders:

```text
23503: update or delete on table "Sellers" violates foreign key constraint "FK_Orders_Sellers_SellerId"
```

Then I loaded the seller **with** the orders (`Include`), and it worked:

```sql
UPDATE "Orders" SET "SellerId" = NULL WHERE "Id" = 1;
UPDATE "Orders" SET "SellerId" = NULL WHERE "Id" = 2;
DELETE FROM "Sellers" WHERE "Id" = 1;
```

By default, whoever empties the column is EF Core, and only in the orders that it knows. To let the database do it, say it:

```csharp
modelBuilder.Entity<Order>()
    .HasOne(o => o.Seller)
    .WithMany(s => s.Orders)
    .OnDelete(DeleteBehavior.SetNull);
```

### Choosing what happens

| Option | What it does | Use for |
|---|---|---|
| `Cascade` | Deletes the children together | What does not exist without the parent: the items of an order |
| `SetNull` | Empties the link | What continues to exist: the order of a seller who left |
| `Restrict` | **Forbids** deleting the parent | What cannot disappear: customer with orders |

My advice: for important data, such as orders and payments, use `Restrict`:

```csharp
modelBuilder.Entity<Order>()
    .HasOne(o => o.Customer)
    .WithMany(c => c.Orders)
    .OnDelete(DeleteBehavior.Restrict);
```

An error at the moment of deleting is much better than a loss that somebody discovers in a month.

### Taking a child out of the list deletes it

```csharp
order.Lines.RemoveAt(0);
await db.SaveChangesAsync();
```

The item was **deleted** from the database. As an item needs an order, there is nowhere for it to stay without one.

### Many on both sides

A product has several tags, and a tag has several products:

```csharp
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public List<Tag> Tags { get; set; } = [];
}

public class Tag
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public List<Product> Products { get; set; } = [];
}
```

EF Core creates the table in the middle alone. If you need to keep something in the link, such as the date, create a class for it, and link the two sides to it.

### Which key to use?

A number that the database generates (`int` or `long`) solves most cases. Do not use something from real life, such as the e-mail, as a key: people change their e-mail. For it, use a unique index: `HasIndex(c => c.Email).IsUnique()`.

## Trade-offs

- **`Cascade` is practical and silent.** Before deleting, count what will go together.
- **In a real system, deleting is rare.** Many times the right thing is to mark it as inactive: see [query filters](global-and-named-query-filters).
- **Shortcuts on both sides are optional.** If you never use `customer.Orders`, do not create it.
- **On .NET 11, it is possible to have the link without the database checking it.** It has surprises: see [links without a constraint](join-pruning-and-foreign-keys-without-constraints).

## Lab

In this lab you configure EF Core relationships on SQLite and watch how the foreign key, the delete behavior, composite and alternate keys, shadow keys and a many-to-many join entity change what happens when rows disappear. You receive the models and two contexts with the configuration points empty (`TODO`), and two `ShopService` methods that throw `NotImplementedException`. The core idea is that the delete behavior decides who has the last word, the database or EF Core, and that this only shows up when the children are not loaded in memory.

**The scenario**

Two small models share the lab, and the tests run on in-memory SQLite with a new context for every check.

- `ShopContext.cs`: categories, suppliers, products, reviews (`Review`) and tags. `Review` has no foreign key property on purpose, so EF creates a shadow `ProductId` column. `ProductTag` is the join entity.
- `LegacyContext.cs`: orders that point at a customer by e-mail and order lines with a two-column key.
- `ShopService.cs`: `GetReviewProductIdAsync` and `DetachReviewAsync` to implement. `DeleteSupplierAsync` is already provided.

Since each check uses a new context, children are never loaded unless the test loads them. That is what exposes the difference between `ClientSetNull` and `SetNull`.

**What you will do, step by step**

1. **Null it in the database (TODO-00).** In `ShopContext`, configure `Product` to `Supplier` with `DeleteBehavior.SetNull`, so the DATABASE nulls `SupplierId` when the supplier is deleted, even if the products were never loaded.
2. **Forbid the delete (TODO-01).** Since `CategoryId` is required, the default is cascade. Configure `Product` to `Category` so deleting a category that still has products fails.
3. **Join entity (TODO-02).** Keep the skip navigations of `Product.Tags`, but use `UsingEntity<ProductTag>` and give `AddedOn` the database default `CURRENT_TIMESTAMP` with `HasDefaultValueSql`.
4. **Composite and alternate keys (TODO-03 and TODO-04).** In `LegacyContext`, declare the primary key `(OrderId, LineNo)` of `OrderLine` and point `Order.CustomerEmail` at `Customer.Email` with `HasForeignKey` and `HasPrincipalKey`.
5. **Read the shadow key (TODO-05).** In `GetReviewProductIdAsync`, read the foreign key column of a `Review` with `EF.Property<int>`.
6. **Delete the orphan (TODO-06).** In `DetachReviewAsync`, load the product with its reviews, remove the review from `product.Reviews` and save, without calling `Remove` on the review: EF must delete it because it cannot exist without a product.

**How you know you are done**

`dotnet test` is green. You should be able to explain why `SetNull` works without loading the products, why the category with products throws `DbUpdateException`, and why changing a customer's e-mail (an alternate key) throws `InvalidOperationException`.

**Optional challenges**

- **TODO-07:** print `Database.GenerateCreateScript()` for `ShopContext` and find the `ON DELETE` clause of each foreign key. Which one has none?

**Prerequisites:** C# and LINQ, `async`/`await`, basic EF Core (`DbContext`, `DbSet`, `SaveChanges`) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The places to fill in are `TODO-NN` comments in `ShopContext.cs`, `LegacyContext.cs` and `ShopService.cs`, and each red test shows what is still missing.

## Documentation Links

- [Introduction to relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships) (doc)
- [Foreign and principal keys in relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships/foreign-and-principal-keys) (doc)
- [Cascade delete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/cascade-delete) (doc)
- [Many-to-many relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships/many-to-many) (doc)
- [Keys, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/keys) (doc)
- [Shadow and indexer properties, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/shadow-properties) (doc)
- [Changing foreign keys and navigations, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/change-tracking/relationship-changes) (doc)
