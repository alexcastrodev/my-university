---
version: 1.3
updatedAt: 2026-12-25
---
## Objective

A common database keeps an order in pieces: the order in one table, the items in another. A **document** database keeps everything together, like a folder with all the papers of the order inside:

```json
{
  "_id": { "$oid": "6b2db61a595edacadd45a43d" },
  "Number": 1,
  "Address": { "City": "Lisboa" },
  "Lines": [{ "Product": "coffee", "Quantity": 2 }]
}
```

EF Core knows how to work with two of them: **MongoDB** and **Azure Cosmos DB**. The code looks the same as always. The way of thinking changes. This lesson shows where.

## Use Cases

- A team that already knows EF Core and will use MongoDB.
- Data that is always read all together, such as an order or a form.
- Deciding between a common database and a document one.

## Deep Dive

I ran the MongoDB part on .NET 10.0.16, with version 10.1.0 of the package, and on .NET 11.0.1, with 11.0.0. The server was MongoDB 8. I did not run Cosmos DB. That part comes from the documentation.

### Setting up

The package is `MongoDB.EntityFrameworkCore`, and it is made by MongoDB. Use the version with the same first number as your EF Core.

```csharp
public class ShopDb(DbContextOptions<ShopDb> options) : DbContext(options)
{
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<Customer> Customers => Set<Customer>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Order>(order =>
        {
            order.ToCollection("orders");
            order.OwnsOne(o => o.Address);
            order.OwnsMany(o => o.Lines);
            order.HasIndex(o => o.Number).IsUnique();
            order.Property(o => o.Version).IsRowVersion();
        });
    }
}
```

```csharp
builder.Services.AddDbContext<ShopDb>(options =>
    options.UseMongoDB("mongodb://localhost:27017", "shop"));
```

`OwnsOne` and `OwnsMany` place the address and the items **inside** the order. There are no migrations. `EnsureCreatedAsync()` created the collections and the indexes.

### What works

| I used | Result |
|---|---|
| Search by a field inside: `o.Address.City == "Lisboa"` | Worked |
| Search in the list: `o.Lines.Any(l => l.Product == "coffee")` | Worked |
| `GroupBy`, `Sum`, `Join` and `Include` | Worked |
| `ExecuteDeleteAsync` | Worked |
| `ToQueryString()` | It does not exist here |

Many old texts say that half of this list fails. In the versions I used, it no longer does.

An index matters here as much as in any database. With 200 thousand orders, the search by city took 38 ms without an index and 1.6 ms with it.

### The danger: old documents

There is no table to force everybody to have the same fields. I added the field `Total` to the class, and an old order did not have it. **The whole list failed**, because of a single document:

```text
Document element is missing for required non-nullable property 'Total'.
```

A new field must accept null, or the old documents must be corrected before:

```csharp
public decimal? Discount { get; set; }
```

The opposite went well. A document had a field that the class did not know. I read it, changed the total and saved. The unknown field **stayed there**.

### Saving more than one

Saving one order with 50 items is one document, and is always whole. That is the big advantage.

Saving two orders together needs a transaction, and MongoDB only has transactions with a *replica set*, that is, a group of servers. On a server alone:

```text
Standalone servers do not support transactions.
```

On your machine, start MongoDB as a group of only one: `mongod --replSet rs0`, and run `rs.initiate()` once.

And two people changing the same order? Without `IsRowVersion()`, the last one erased the change of the other, without an error. With it, `DbUpdateConcurrencyException`.

### What goes together, and what goes separately

- **Together:** what is born and dies with the order, and has a limit. The items, the delivery address.
- **Separately:** what lives alone or grows without end. The customer, the comments of a famous product.

Each document has a limit of 16 MB. See [how to model in MongoDB](/databases/database-concepts/mongodb-schema-design-patterns).

### And Cosmos DB?

It is the document database of Azure. The most important choice is the **partition key**, the field that says in which "drawer" the document stays:

```csharp
order.HasPartitionKey(o => o.CustomerId);
```

You pay for each operation. A search with the key opens one drawer, and is cheap. Without it, it opens all of them. The key cannot be changed later, so think about it before anything else.

In it, there is no `Include`, and everything must be `async`.

## Trade-offs

- **Reports that cross many things** are easier in a common database.
- **The rules stay in your code.** No foreign key prevents an order from pointing to a customer who does not exist.
- **If you are in doubt, use PostgreSQL.** It also keeps [JSON inside a column](json-columns-and-complex-types), with everything else that you already know.

## Documentation Links

- [Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/) (doc)
- [Modeling with the Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/modeling) (doc)
- [Querying with the Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/querying) (doc)
- [Saving data with the Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/saving) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Database providers, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/) (doc)
- [Partitioning and horizontal scaling in Azure Cosmos DB, Microsoft Learn](https://learn.microsoft.com/en-us/azure/cosmos-db/partitioning-overview) (doc)
- [MongoDB Entity Framework Core Provider documentation](https://www.mongodb.com/docs/entity-framework/current/) (doc)
- [Feature limitations, MongoDB EF Core Provider](https://www.mongodb.com/docs/entity-framework/current/limitations/) (doc)
- [Embedded relationships and manual references, MongoDB EF Core Provider](https://www.mongodb.com/docs/entity-framework/current/model-data/relationships/) (doc)
- [Batch changes with transactions, MongoDB EF Core Provider](https://www.mongodb.com/docs/entity-framework/current/interact-data/transactions/) (doc)
