---
version: 1.3
updatedAt: 2026-12-25
---
## Objective

EF Core 11 came out in November 2026, together with .NET 11. I ran the same query on both versions, with 300 thousand posts:

| | EF Core 10 | EF Core 11 |
|---|---|---|
| Group the posts by blog, with the name of the blog | 203 ms | **30 ms** |

The code is identical. Who changed was the translator, which now writes better SQL. It is like changing the GPS of the car: the destination is the same, but the route no longer passes twice through the same street.

This lesson shows what came for free, and what you can start to use.

## Use Cases

- Deciding if it is worth going from 10 to 11.
- Using the new operators.
- Understanding why the SQL in the logs changed.

## Deep Dive

I ran the examples on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### For free: better SQL

The query in the table above:

```csharp
var top = await db.Posts
    .GroupBy(p => p.BlogId)
    .Select(g => new { g.Key, Top = g.Max(p => p.Blog.Name) })
    .ToListAsync();
```

```sql
-- EF Core 10: one more search inside, for each blog
SELECT p."BlogId" AS "Key", (
    SELECT max(b."Name")
    FROM "Posts" AS p0
    INNER JOIN "Blogs" AS b ON p0."BlogId" = b."Id"
    WHERE p."BlogId" = p0."BlogId") AS "Top"
FROM "Posts" AS p
GROUP BY p."BlogId"

-- EF Core 11: a single pass
SELECT p."BlogId" AS "Key", max(b."Name") AS "Top"
FROM "Posts" AS p
INNER JOIN "Blogs" AS b ON p."BlogId" = b."Id"
GROUP BY p."BlogId"
```

Do not expect this in everything. It depends on the query. In another test, with `AsSplitQuery`, I did not see a clear difference.

EF Core 11 also removes the joins that nobody uses. This **may change the number of lines** if there are orders without a customer. See [the lesson about this](join-pruning-and-foreign-keys-without-constraints).

### New operators

```csharp
// The blog with the most posts
var champion = await db.Blogs.MaxByAsync(b => b.Posts.Count);

// Exists, from the lists of C#, now becomes SQL
var popular = await db.Blogs.Where(b => b.Posts.Exists(p => p.Views > 975)).ToListAsync();

// Everybody from both sides, with or without a pair
var both = await db.Set<A>()
    .FullJoin(db.Set<B>(), a => a.Id, b => b.Id, (a, b) => new { a, b })
    .ToListAsync();
```

On EF Core 10, `Exists` gave an error, and the other two did not exist.

### An index inside the JSON

```csharp
modelBuilder.Entity<Customer>().ComplexProperty(c => c.Contact, c => c.ToJson());
modelBuilder.Entity<Customer>().HasIndex("Contact.City");
```

It creates the index on that field. On version 10, you had to write the SQL in the migration.

### Two branches with migrations

Two people create a migration each, in separate branches. Before, Git joined both without complaining, and the order could be wrong. Now the file keeps the name of the last migration, and Git shows a **conflict**. It is on purpose: redo one of them on top of the other. See [the work with migrations](ef-core-migrations-workflow).

### For those who use SQL Server 2025

There are vector and text indexes created by the model, and the order by relevance. I did not run these on a server. The lessons: [vectors](ef-core-vector-search-with-sql-server-2025), [text](full-text-search-with-ef-core) and [JSON](sql-server-json-contains-and-path-exists-in-ef-core).

## Trade-offs

- **It needs .NET 11, with shorter support.** EF Core 10 goes until November 2028.
- **There are changes that the compiler does not show.** Read [the upgrade guide](upgrading-from-ef-core-10-to-11-breaking-changes) before.
- **The package of your database must have version 11.** The ones for PostgreSQL, SQLite, SQL Server and MongoDB already do.

## Documentation Links

- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
- [Breaking changes in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/breaking-changes) (doc)
- [Vector search, SQL Server provider, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/vector-search) (doc)
- [Complex types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/complex-types) (doc)
- [Migrations overview, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/) (doc)
- [.NET 11 release notes, GitHub](https://github.com/dotnet/core/tree/main/release-notes/11.0) (doc)
