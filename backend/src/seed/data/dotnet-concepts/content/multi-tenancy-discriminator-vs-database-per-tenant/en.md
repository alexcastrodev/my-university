---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

One system, two companies using it. Each one can only see its own invoices. I wrote the filter in four ways, and opened the system first as customer 1, and then as customer 2:

| Where the filter takes the customer from | Customer 1 saw | Customer 2 saw |
|---|---|---|
| A property of the `DbContext` | a1, a2 | b1, b2 |
| A `static` field | a1, a2 | **a1, a2** |
| An `AsyncLocal` | a1, a2 | **a1, a2** |
| A variable inside `OnModelCreating` | a1, a2 | **a1, a2** |

Three of the four showed the data of another company. No error, no warning. With only one customer, all of them seem to work.

It is like a building in which each apartment has its own key. This lesson shows how to make the keys, and how to check that one does not open the door of the other.

## Use Cases

- A system sold to several companies.
- Deciding between one database for everybody or one for each customer.
- Reviewing the separation before a problem happens.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### One database for everybody

Each table has a column that says whose the line is:

```csharp
public class ShopDb(DbContextOptions<ShopDb> options, ITenantProvider tenant)
    : DbContext(options)
{
    public int TenantId => tenant.TenantId;

    public DbSet<Invoice> Invoices => Set<Invoice>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Invoice>().HasQueryFilter(i => i.TenantId == TenantId);
        modelBuilder.Entity<Invoice>().HasIndex(i => new { i.TenantId, i.Number }).IsUnique();
    }
}
```

Why did the other ways fail? EF Core assembles the query **once**, and keeps it. A `static` or a common variable is recorded as a fixed number: that of the first customer. Only what comes from the **`DbContext` itself** is asked again at each use.

To check, look at the SQL with `ToQueryString()`. There must be a parameter, and not a number.

Notice the index: the number of the invoice is unique **for each customer**. Without `TenantId` in it, one company could not use a number that the other already has.

### The filter does not protect the writing

Customer 1 sent a change for the invoice `Id = 3`, which belongs to customer 2:

```csharp
db.Update(new Invoice { Id = 3, TenantId = 1, Name = "stolen" });
await db.SaveChangesAsync();
```

It worked. The invoice **changed owner**. So never use `Update` with what came from the screen. Search first, because the search has the filter:

```csharp
var invoice = await db.Invoices.SingleOrDefaultAsync(i => i.Id == id);
if (invoice is null) return Results.NotFound();
```

### A second lock, in the database

People make mistakes. PostgreSQL can apply the same rule by itself, below your code. It is called *row-level security*:

```sql
CREATE ROLE app_user LOGIN PASSWORD '...';
GRANT SELECT, INSERT, UPDATE, DELETE ON "Invoices" TO app_user;

ALTER TABLE "Invoices" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant ON "Invoices"
    USING ("TenantId" = nullif(current_setting('app.tenant', true), '')::int);
```

At each connection, the program says who the customer is:

```csharp
public class TenantConnection(ITenantProvider tenant) : DbConnectionInterceptor
{
    public override async Task ConnectionOpenedAsync(
        DbConnection connection, ConnectionEndEventData data, CancellationToken ct = default)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT set_config('app.tenant', @tenant, false)";

        var parameter = command.CreateParameter();
        parameter.ParameterName = "tenant";
        parameter.Value = tenant.TenantId.ToString();
        command.Parameters.Add(parameter);

        await command.ExecuteNonQueryAsync(ct);
    }
}
```

Now even forgetting everything it is protected:

| | Common query | With `IgnoreQueryFilters` | SQL by hand |
|---|---|---|---|
| Without the second lock | 2 | **4** | **4** |
| With it | 2 | 2 | 2 |

The theft of the invoice also failed. And forgetting to say who the customer is brings **0 lines**, which is the safe side.

Attention: this does not apply to the administrator. I connected as `postgres`, and it saw the 4. The program needs a user of its own, which is not the owner of the tables.

### Or a database for each one

| | One database for everybody | One database for each customer |
|---|---|---|
| Separation | Depends on your code | Physical |
| Cost | Low | Grows with the customers |
| Changing the tables | Once | Once **for each** customer |
| Restoring only one customer | Difficult | Easy |

There is also the middle: one database, and a *schema* for each customer. The documentation of EF Core does not recommend it, and the migrations do not work well with it.

Start with one database for everybody, with the second lock. Separate only the customers that require it, by contract or by size.

### The test that you must have

Create two customers in the test, **in the same process**, and open the second after the first. Check that each one sees only its own. This test catches the three errors in the first table.

## Trade-offs

- **The second lock makes the code a little more complex**, and is worth it for any data that matters.
- **Reports that join everybody** need another user in the database. Do not turn off the filter in the common one.
- **With several rules in the same table**, use [named filters](global-and-named-query-filters).

## Documentation Links

- [Multi-tenancy, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/multitenancy) (doc)
- [Global query filters, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/filters) (doc)
- [DbContext lifetime, configuration, and initialization, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/dbcontext-configuration/) (doc)
- [Alternating between multiple models with the same DbContext type, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/dynamic-model) (doc)
- [ASP.NET Core Blazor with Entity Framework Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/blazor-ef-core?view=aspnetcore-10.0) (doc)
- [Row Security Policies, PostgreSQL documentation](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) (doc)
