---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

I loaded the same 100,000 products in three ways:

| Query | Memory |
|---|---|
| `db.Products.ToListAsync()` | 83 MB |
| The same, with `AsNoTracking()` | 52 MB |
| `Select` with only the 3 columns that I use | **11 MB** |

The `DbContext` is an assistant with a notebook. For each object that it hands you, it writes down a copy: "this is how it was". When you say "save", it compares each one and discovers what changed.

It is useful if you are going to change something. If you are only going to read, it is a lot of writing for nothing.

## Use Cases

- Making a reading query lighter.
- Understanding the error "a second operation was started on this context".
- Using the database in a background service.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### What the notebook gives you

```csharp
var product = await db.Products.SingleAsync(p => p.Id == 1);
product.Price = 7;
await db.SaveChangesAsync();
```

```sql
UPDATE "Products" SET "Price" = @p0 WHERE "Id" = @p1
```

Only the column that changed was in the command. If I put the **same** price again, it sent nothing.

### What the notebook costs

With the 100,000 products written down, I called `SaveChangesAsync` **without having changed anything**:

| | Time |
|---|---|
| With 100,000 written down | 316 ms |
| Without anything written down | less than 1 ms |

It compared all of them, one by one, only to discover that there was nothing to do.

So, to read:

```csharp
var products = await db.Products
    .Select(p => new ProductRow(p.Id, p.Name, p.Price))
    .ToListAsync();
```

Prefer the `Select`: it brings less, and nothing is written down. Use `AsNoTracking()` when you need the whole object.

A trap: if you change an object that came with `AsNoTracking` and call `SaveChangesAsync`, it saves **0 lines, without an error**. It is not in the notebook.

### How long does it live?

**One task, one `DbContext`.** In an API, `AddDbContext` already does this: one for each request.

If it lives too long, it gets old. I read a product with price 3, another program changed it to 555, and I read it again with the same `DbContext`: it said **3**. It looked in the notebook. `ReloadAsync` brought the 555.

### One thing at a time

```csharp
await Task.WhenAll(
    db.Products.CountAsync(),
    db.Products.MaxAsync(p => p.Price));
```

```text
InvalidOperationException: A second operation was started on this context instance...
```

It has only one pair of hands. Wait for one, and then ask for the other. Or use two.

This error can hide. With a table of only 50 lines, I repeated it 200 times on .NET 10: it failed in 198, and **2 passed**. So a test that passed does not prove that the code is right.

### In a background service

A service lives for the whole life of the program, and the `DbContext` should live a little. Ask for the factory:

```csharp
public class NightlyJob(IDbContextFactory<ShopDb> factory) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(24));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            await using var db = await factory.CreateDbContextAsync(stoppingToken);
            await db.Products.Where(p => p.Price == 0).ExecuteDeleteAsync(stoppingToken);
        }
    }
}
```

```csharp
builder.Services.AddDbContextFactory<ShopDb>(o => o.UseNpgsql(connectionString));
builder.Services.AddHostedService<NightlyJob>();
```

If you ask for the `DbContext` directly, in development .NET does not even let the program start: `Cannot consume scoped service 'ShopDb' from singleton`.

### Inserting a lot

```csharp
foreach (var chunk in products.Chunk(500))
{
    db.Products.AddRange(chunk);
    await db.SaveChangesAsync();
    db.ChangeTracker.Clear();
}
```

`Clear` tears out the pages of the notebook at each group. For 30,000 lines, it went from 3.2 to 1.4 seconds on .NET 10, and from 2.7 to 1.6 on .NET 11.

### Be careful with `AddDbContextPool`

It uses the same `DbContext` again in the next requests, to save the cost of creating it. EF Core cleans the notebook. But it does not know what **you** created:

```csharp
public class ShopDb(DbContextOptions<ShopDb> options) : DbContext(options)
{
    public string? Tenant { get; set; }
}
```

I filled `Tenant` with "Ana" in the first request. The second one, which had not filled anything, read:

```text
Ana
```

In a system with several customers, this shows the data of one to another. With `AddDbContextPool`, do not keep anything of your own in the class. With the common `AddDbContext`, this does not happen.

## Trade-offs

- **`AsNoTracking` in everything is not good either.** On a screen of editing, the notebook is what makes the saving simple.
- **`AddDbContextPool` gains little.** Creating a `DbContext` is cheap compared to going to the database. Use it only if you measured it.
- **In Blazor, the rule changes**, because "one request" can last hours. See [data in Blazor](blazor-data-access-and-streaming-rendering).

## Documentation Links

- [DbContext lifetime, configuration, and initialization, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/dbcontext-configuration/) (doc)
- [Advanced performance topics, DbContext pooling, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/advanced-performance-topics) (doc)
- [Change tracking in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/change-tracking/) (doc)
- [Tracking vs. no-tracking queries, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/tracking) (doc)
