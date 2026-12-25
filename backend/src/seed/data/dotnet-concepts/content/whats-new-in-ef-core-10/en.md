---
version: 1.3
updatedAt: 2026-12-25
---
## Objective

EF Core 10 came out in November 2025, and has support until **November 2028**. It is the version with long support, and that is why many companies stay on it.

The official list has dozens of items. It is like the manual of a new phone: you will use five things every day, and the rest almost never. Here are those five, and where to learn each one.

## Use Cases

- Arriving from EF Core 8 or 9.
- Finding out if something you did by hand is now ready.
- Choosing the next lesson to read.

## Deep Dive

I ran the examples on .NET 10.0.16, with PostgreSQL 18.

### Filters with a name

Before, each table had only one filter. Now each one has a name, and you turn off only the one you want:

```csharp
modelBuilder.Entity<Post>()
    .HasQueryFilter("off", p => !p.Off)
    .HasQueryFilter("gone", p => !p.Gone);

var all = await db.Posts.IgnoreQueryFilters(["gone"]).CountAsync();
```

In my test, there were 205,714 lines with both filters, 240,000 without the second, and 300,000 without any. It avoids an old danger: turning off the filter of the deleted ones and, together with it, the one that [separates the customers](multi-tenancy-discriminator-vs-database-per-tenant).

Full lesson: [global and named filters](global-and-named-query-filters).

### `LeftJoin`

"All the blogs, even those without a post". Before, it took three commands that nobody knew by heart. Now:

```csharp
var list = await db.Blogs
    .LeftJoin(db.Posts, b => b.Id, p => p.BlogId,
        (b, p) => new { b.Name, Title = p == null ? null : p.Title })
    .ToListAsync();
```

### Mass updates with `if`

`ExecuteUpdateAsync` changes many lines with a single command. Now it accepts common C# inside:

```csharp
await db.Blogs.Where(b => b.Id < 4).ExecuteUpdateAsync(s =>
{
    s.SetProperty(b => b.Old, true);
    if (rename) s.SetProperty(b => b.Name, b => b.Name + "!");
});
```

Remember that it does not go through `SaveChanges`. The [audit by interceptor](ef-core-interceptors-events-and-auditing) does not see it.

### Objects inside a column

The complex types can now be kept as JSON, and be null. For an address or some preferences, you no longer need another table. Full lesson: [JSON and complex types](json-columns-and-complex-types).

### Migrations, one at a time

Each migration now has its own transaction. If the third fails, the first two stay in the database. Know this before [applying them in production](applying-migrations-in-production).

### For those who use SQL Server and Cosmos DB

There are the `json` and `vector` types of SQL Server 2025, and text search in Cosmos DB. I did not run them. The details are in the lessons about [vectors](ef-core-vector-search-with-sql-server-2025) and about [Cosmos DB](ef-core-nosql-cosmos-db-and-mongodb).

## Trade-offs

- **It needs .NET 10.** It does not run on an older version.
- **Upgrading does not oblige you to use the novelties.** Change the version first, test, and only then improve the code.
- **Version 11 already exists**, with shorter support. See [what it brings](whats-new-in-ef-core-11) and [how to choose](dotnet-support-lifecycle-and-choosing-a-target).

## Documentation Links

- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Breaking changes in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/breaking-changes) (doc)
- [Vector search, SQL Server provider, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/vector-search) (doc)
- [Full-text search, Cosmos DB provider, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/full-text-search) (doc)
- [Complex types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/complex-types) (doc)
- [Global query filters, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/filters) (doc)
