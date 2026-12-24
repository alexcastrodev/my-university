---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

I have this field, with a limit of 50 letters:

```csharp
[MaxLength(50)]
public string Nickname { get; set; } = "";
```

And, in another file, somebody put a general rule: "every text has 200". The result in the model was **200**. My limit was ignored, without a warning.

EF Core needs to know how your tables are. You can say it in three ways, and they give orders to each other, as in a company: whoever is higher up decides.

## Use Cases

- Understanding why a column came out with another size or name.
- Organizing the configuration of a system with many tables.
- Making a search faster with an index.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### The three ways

| | Example | Strength |
|---|---|---|
| **Convention**: it guesses | `Id` becomes the key | Weak |
| **Attribute**: a note on the property | `[MaxLength(50)]` | Medium |
| **Fluent API**: code in the `DbContext` | `.HasMaxLength(100)` | **Strong** |

With an attribute of 50 and a Fluent API of 100 on the same property, the result was 100.

### What it guesses alone

- `Id`, or `CustomerId` in the class `Customer`, is the key;
- `string` cannot be empty in the database, and `string?` can;
- `CustomerId` in the class `Order` links to `Customer`, and gets an index.

So start by writing only the class. Configure what is **different**.

### One configuration class for each table

```csharp
public class CustomerConfiguration : IEntityTypeConfiguration<Customer>
{
    public void Configure(EntityTypeBuilder<Customer> builder)
    {
        builder.ToTable("customers");
        builder.Property(c => c.Name).HasMaxLength(100);
        builder.HasIndex(c => c.Email).IsUnique();
    }
}
```

```csharp
protected override void OnModelCreating(ModelBuilder modelBuilder) =>
    modelBuilder.ApplyConfigurationsFromAssembly(typeof(ShopDb).Assembly);
```

This line finds all of them. The `DbContext` stays small, and your class stays free from notes about the database.

### The general rule that ignored my limit

```csharp
protected override void ConfigureConventions(ModelConfigurationBuilder builder) =>
    builder.Properties<string>().HaveMaxLength(200);
```

The name says "conventions", but it has the strength of the Fluent API. So it wins over the attributes:

| Property | Without a rule | With `HaveMaxLength(200)` | With a real convention |
|---|---|---|---|
| Without anything | no limit | 200 | 200 |
| `[MaxLength(50)]` | 50 | **200** | 50 |
| Fluent API with 100 | 100 | 100 | 100 |

If you want a default value that accepts exceptions, make a real convention:

```csharp
public class DefaultTextLength : IModelFinalizingConvention
{
    public void ProcessModelFinalizing(
        IConventionModelBuilder modelBuilder,
        IConventionContext<IConventionModelBuilder> context)
    {
        var texts = modelBuilder.Metadata.GetEntityTypes()
            .SelectMany(entity => entity.GetDeclaredProperties())
            .Where(property => property.ClrType == typeof(string));

        foreach (var text in texts)
            text.Builder.HasMaxLength(200);
    }
}
```

```csharp
builder.Conventions.Add(_ => new DefaultTextLength());
```

Use `Properties<T>()` for what **has no** exception, and this one for the rest.

### The index is worth more than all the rest

I searched for a customer among 300,000:

| Column | Time of each search |
|---|---|
| Without an index | 18.3 ms |
| With an index | **0.4 ms** |

It is the difference between reading the whole book and looking at the index at the end. `HasIndex` creates it. EF Core only does it alone for the columns that link tables. For the ones you use in searches, **you** need to ask.

And `IsUnique()` guarantees that there are no repeated ones, even with two people registering together.

### Always look at the result

The model is only a drawing. What counts is what goes to the database. Read [the migration](ef-core-migrations-workflow) that it generated:

- `decimal` without a precision accepts any size in PostgreSQL. In SQL Server, say it: `.HasPrecision(18, 2)`;
- a text without a limit becomes `text` in PostgreSQL.

## Trade-offs

- **Attributes are easier to see**, next to the property. For a small project, they are enough. Choose one way and use it in everything.
- **Each index makes the writing a little slower**, and takes up space. Create it for the searches you really make.
- **EF Core builds the model only once.** If the configuration changes for each customer, this does not work without extra care.

## Lab

In this lab you see who wins when a convention, a data annotation and the Fluent API disagree, and you organize the model configuration with `IEntityTypeConfiguration<T>`, a model finalizing convention and `HasData`. You receive `Product` and `Category` mapped only by conventions and attributes, and the configuration points are empty, with `TODO` comments. The core idea is that the EF Core model is a layered set of metadata (convention, attribute, Fluent API), and the tests inspect that metadata instead of opening a database server.

**The scenario**

A shop has products and categories, and the model needs table and column names, lengths, indexes, enum conversion and seed data.

- `Entities.cs`: `Product` (with `[MaxLength(50)]` on `Name`, `Sku`, `Price`, a `Status` enum, `CachedLabel`) and `Category` (with `[MaxLength(50)]` on `Slug`).
- `Configurations.cs`: `ProductConfiguration` and `CategoryConfiguration`, both `IEntityTypeConfiguration<T>`.
- `ShopDbContext.cs`: `OnModelCreating`, `ConfigureConventions` and the `DefaultStringLengthConvention` (an `IModelFinalizingConvention`).
- `ShopDbOptions.cs`: the context options, using in-memory SQLite.

The tests read the model metadata (`IModel`) and also create the database with `EnsureCreated` to see `HasData` and the unique index at work.

**What you will do, step by step**

1. **Table and length (TODO-00).** In `ProductConfiguration`, map `Product` to the `products` table and allow 120 characters in `Name`. Since `Name` also has `[MaxLength(50)]`, find out who wins (the Fluent API).
2. **Unique Sku (TODO-01).** Limit `Sku` to 20 characters and create a unique index.
3. **Price column (TODO-02).** Store `Price` in the `unit_price` column with precision 18 and scale 2.
4. **Out of the model (TODO-03).** Ignore `CachedLabel`, a runtime-only value.
5. **Apply the configurations (TODO-04).** In `OnModelCreating`, apply every `IEntityTypeConfiguration<T>` in the assembly.
6. **Length convention (TODO-05 and TODO-06).** In `DefaultStringLengthConvention`, give every string property 200 characters through the convention builder (`property.Builder.HasMaxLength`), so attributes and Fluent calls can still override it. Register it in `ConfigureConventions` and store `ProductStatus` as text.
7. **Seed data (TODO-07).** In `CategoryConfiguration`, use `HasData` for two categories: Id 1 "Books" (slug "books") and Id 2 "Games" (slug "games"). `HasData` needs explicit keys.

**How you know you are done**

`dotnet test` is green. You should be able to explain why `Category.Slug` keeps 50 characters even with the 200 character convention, and why `Category` stays in the `Categories` table while `Product` goes to `products`.

**Optional challenges**

- **TODO-08:** in `ShopDbOptions`, a `UseSeeding` that adds a third category at runtime. Compare with `HasData`: only `HasData` lands in a migration.
- **TODO-09:** a check constraint `CK_products_price` so `unit_price` cannot be negative.
- **TODO-10:** in `PreConventionShopDbContext`, set the default length with `Properties<string>().HaveMaxLength` and see what happens to the `[MaxLength(50)]` on `Category.Slug`.

**Prerequisites:** EF Core basics (`DbContext`, `DbSet`, the idea of migrations), attributes such as `[MaxLength]` and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The tests use in-memory SQLite, with no server. The places to fill in are `TODO-NN` comments inside `Configurations.cs`, `ShopDbContext.cs` and `ShopDbOptions.cs`, and each red test points at what is still missing.

## Documentation Links

- [Creating and configuring a model, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/) (doc)
- [Model bulk configuration, ConfigureConventions and custom conventions, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/bulk-configuration) (doc)
- [Entity properties, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/entity-properties) (doc)
- [Data seeding, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/data-seeding) (doc)
- [Compiled models, advanced performance topics, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/advanced-performance-topics#compiled-models) (doc)
- [EF Core tools reference, dotnet ef, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet) (doc)
- [SQLite EF Core database provider limitations, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
