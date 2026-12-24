---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

My system has two rules for the blogs: hide the **deleted** ones, and show only those of the **current customer**. For a recycle bin screen, I needed to see the deleted ones:

```csharp
db.Blogs.IgnoreQueryFilters()
```

| | What came |
|---|---|
| Normal | alive |
| With `IgnoreQueryFilters()` | alive, deleted, **somebody else's** |

It turned off **all** the filters. One customer saw the data of another.

A query filter is like tinted glasses: you put them on once, and everything you look at has the color. It is a great help. The danger is forgetting that you are wearing them, or taking them off without wanting to.

## Use Cases

- Soft delete: marking as deleted, without erasing.
- A system with several customers in the same database.
- Turning off one rule without turning off the other.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### Two rules, with names

```csharp
public class ShopDb(DbContextOptions<ShopDb> options, ICurrentTenant tenant)
    : DbContext(options)
{
    public const string SoftDelete = "SoftDelete";
    public const string Tenant = "Tenant";

    private readonly string _tenantId = tenant.Id;

    public DbSet<Blog> Blogs => Set<Blog>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Blog>()
            .HasQueryFilter(SoftDelete, blog => !blog.IsDeleted)
            .HasQueryFilter(Tenant, blog => blog.TenantId == _tenantId);
    }
}
```

Since EF Core 10, each filter can have a name. From now on, `db.Blogs` already comes filtered, in any query. And you can turn off **only one**:

```csharp
db.Blogs.IgnoreQueryFilters([ShopDb.SoftDelete])
```

The result: `alive, deleted`. The rule of the customer continued on.

Use the constants. I wrote the name wrong on purpose, and there was no error: the filter simply continued on.

### Posts that disappear

There are 3 posts in the table. Look:

```csharp
await db.Posts.ToListAsync();

await db.Posts.Include(post => post.Blog).ToListAsync();
```

The first one brought 3. The second, **1**. Asking for the blog together made the posts of the hidden blogs disappear.

And the first is also a problem: it showed posts of another customer, because the filter is on `Blog`, and not on `Post`. The solution for both is the same rule on the post:

```csharp
modelBuilder.Entity<Post>()
    .HasQueryFilter(ShopDb.SoftDelete, post => !post.Blog.IsDeleted)
    .HasQueryFilter(ShopDb.Tenant, post => post.Blog.TenantId == _tenantId);
```

### What the filter does not cover

| | Is it filtered? |
|---|---|
| `db.Blogs`, `FindAsync`, `ExecuteUpdateAsync` | Yes |
| `db.Blogs.FromSql(...)` | Yes |
| `db.Database.SqlQuery<T>(...)` | **No**: the 3 came |
| `db.Database.ExecuteSqlAsync(...)` | **No** |
| Writing | **No**: I recorded a blog for another customer |

The filter is for **reading** through EF Core. When writing, fill in the customer yourself, in a single place, such as an [interceptor](ef-core-interceptors-events-and-auditing).

### A deleted item still occupies the name

I deleted a blog (marked it) and tried to create another with the same name:

```text
23505: duplicate key value violates unique constraint
```

For the database, it is still there. Make the index look only at the live ones:

```csharp
modelBuilder.Entity<Blog>()
    .HasIndex(blog => blog.Name)
    .IsUnique()
    .HasFilter("\"IsDeleted\" = false");
```

### Before EF Core 10

There was only one filter for each class, without a name. Calling `HasQueryFilter` twice did not add up: **the second erased the first**. If you update an old project, look for this.

## Trade-offs

- **It is a help, not a lock.** Anybody on the team can turn it off. To separate customers with safety, add a rule in the database too: see [multi-tenancy](multi-tenancy-discriminator-vs-database-per-tenant).
- **Deleting for real is sometimes mandatory.** Privacy laws may require erasing the data. Marking is not erasing.
- **Think about the index.** These columns enter **every** query.
- **Test with two customers and one deleted item.** With only one of each, the error does not appear.

## Lab

In this lab you declare soft delete and multi-tenancy once in the model, switch off one rule at a time with named filters, and apply one rule to every entity that has the flag. You receive `AppDbContext` with two entities that have `IsDeleted` and a tenant id on `Blog`, but no filters, so every query returns every row of every tenant. Your job is to add the filters and then the queries that deliberately bypass one of them. The core idea is that naming the filters (EF Core 10) lets you ignore just one, instead of the all-or-nothing `IgnoreQueryFilters()` that also drops tenant isolation.

**The scenario**

A blog belongs to a tenant and can be soft deleted, and a post can also be soft deleted.

- `Entities.cs`: the `ISoftDelete` interface, `Blog` (with `TenantId` and `IsDeleted`) and `Post` (with `IsDeleted`).
- `AppDbContext.cs`: the context, which receives the `tenantId`, and the constants `SoftDeletionFilter` and `TenantFilter`. Sharing the names between the model and the queries avoids typos, which `IgnoreQueryFilters` accepts silently.
- `BlogQueries.cs`: `Visible` (ready), plus `IncludingDeleted`, `AcrossTenants` and `Undelete` to adjust.

The tests use in-memory SQLite and seed blogs for two tenants (`t1` and `t2`), each with one deleted blog.

**What you will do, step by step**

1. **Tenant filter (TODO-00).** In `OnModelCreating`, add a named filter `TenantFilter` on `Blog`: only rows whose `TenantId` equals `_tenantId`, using the `HasQueryFilter` overload that takes a name. The lambda reads the field, and EF turns it into a parameter per context instance.
2. **Soft delete everywhere (TODO-01).** Loop over the entity types that implement `ISoftDelete` and give each one a named filter `SoftDeletionFilter` for `IsDeleted == false`. The lambda has to be built with `System.Linq.Expressions` and applied with `entityType.SetQueryFilter(name, lambda)`.
3. **Include deleted (TODO-02).** In `IncludingDeleted`, ignore only the soft-delete filter: the tenant still applies.
4. **Cross tenants (TODO-03).** In `AcrossTenants`, ignore only the tenant filter: deleted rows stay hidden.
5. **Undelete safely (TODO-04).** In `Undelete`, find the blog with only the soft-delete filter off. The tenant filter must stay on, so another tenant's blog stays out of reach.

**How you know you are done**

`dotnet test` is green. You should be able to explain why `Undelete` with an unnamed `IgnoreQueryFilters()` would be a security bug, why `Blog` has two filters and `Post` only one, and why each context instance sees its own tenant.

**Optional challenges**

- **TODO-05:** call `IgnoreQueryFilters(["Typo"])` and check the result. Does EF Core complain about a name that does not exist?
- **TODO-06:** add an unnamed `HasQueryFilter` next to the named ones and read the exception raised when the model is built. There is no test for these two challenges.

**Prerequisites:** basic EF Core (`DbContext`, `DbSet`, LINQ queries), lambdas and expression trees (read the code, you will build one) and the .NET 10 SDK. The tests use in-memory SQLite, no Docker.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. `OnModelCreating` is empty with `TODO-00` and `TODO-01` comments, and `IncludingDeleted`, `AcrossTenants` and `Undelete` do not ignore any filter yet, so the red tests show what is left.

## Documentation Links

- [Global query filters, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/filters) (doc)
- [What's new in EF Core 10, named query filters, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Multi-tenancy in EF Core applications, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/multitenancy) (doc)
- [EntityTypeBuilder.HasQueryFilter, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.metadata.builders.entitytypebuilder-1.hasqueryfilter) (doc)
- [EntityFrameworkQueryableExtensions.IgnoreQueryFilters, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.entityframeworkqueryableextensions.ignorequeryfilters) (doc)
