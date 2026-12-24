---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A cache is a notebook beside the phone. You look for a number once, write it down, and the next time you only read it.

In .NET, there is an old notebook, `IMemoryCache`, and a new one, `HybridCache`. I made 100 requests **at the same time**, with the notebook empty:

| Cache | Times it went to the database |
|---|---|
| `IMemoryCache` | **100** |
| `HybridCache` | **1** |

With the old one, everybody saw the notebook empty and ran to look for it. With the new one, one goes, and the others wait. This is worth most exactly at the hour with the most people.

## Use Cases

- A query that is slow and changes little, such as a list of products.
- A call to an outside service that charges per use.
- Sharing the ready answer between several copies of the application.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a query of 200 ms.

### Begin with HybridCache

```bash
dotnet add package Microsoft.Extensions.Caching.Hybrid
```

```csharp
builder.Services.AddHybridCache(o =>
    o.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),
        LocalCacheExpiration = TimeSpan.FromSeconds(30)
    });
```

```csharp
string[] tags = ["products"];

app.MapGet("/products/{id:int}", async (int id, HybridCache cache, AppDbContext db, CancellationToken ct) =>
    await cache.GetOrCreateAsync(
        $"product/{id}",
        async token => await db.Products.FindAsync([id], token),
        tags: tags,
        cancellationToken: ct));
```

Read it like this: "give me `product/42`; if you don't have it, do this". The first time took 201 ms. The next ones, about **1 microsecond**.

### Erasing when the data changes

```csharp
await db.SaveChangesAsync(ct);
await cache.RemoveByTagAsync("products", ct);
```

The **tag** is a label. This erases all the products at once, without knowing each key.

### With several copies of the application

Each copy has its own memory. To share, add Redis:

```csharp
builder.Services.AddStackExchangeRedisCache(o => o.Configuration = "redis:6379");
```

You change nothing else: `HybridCache` begins to use both. It looks first in the memory, then in Redis, and only then in the database.

I put two copies, A and B, with the memory time at 2 seconds:

| Moment | A | B |
|---|---|---|
| A looked for it, B asked soon after | v1 | v1, without going to the database |
| A erased it | v2 | **v1**, the old one |
| 2 seconds later | v2 | v2 |

A cannot erase the memory of B. The `LocalCacheExpiration` is how long B can be wrong: choose a value you accept.

### Always give a deadline

`IMemoryCache` has two types:

- **absolute**: "it is valid for 5 minutes", and it is over;
- **sliding**: "it is valid for 5 minutes since the last use".

With only the second, something read all the time **never** expires. In my test, after 1.5 seconds of constant reading, the entry of 0.4 seconds was still there. Use the absolute one, or both together.

### The list that changed alone

I took a list from the cache and added an item to it. In `IMemoryCache`, the next person received the list **with my item**: it was the same object. `HybridCache` delivered a copy. If you use the old one, keep only things that nobody changes.

### Choosing the key

- Put a separator: `order/42/123`, and not `order42123`, which can be 42 and 123 or 421 and 23.
- Include everything that changes the answer: language, currency, and **the person**, if the data are theirs.
- Do not use free text from the user: they could fill your memory.

### Errors are not kept

If the query fails, the next request tries again. It is what we want, but remember: with the database down, everybody goes to it.

## Trade-offs

- **The data may be old.** Do not keep in cache what decides money, such as the balance at the time of payment.
- **It uses memory, and does not know when to stop.** `IMemoryCache` has a `SizeLimit`, and with it every entry needs to say its size.
- **It hides a slow query.** Try first an [index](/databases/database-concepts/postgresql-index-types-and-when-to-use-each) in the database: it solves it for everybody, and does not get old.

## Documentation Links

- [HybridCache library in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/hybrid?view=aspnetcore-10.0) (doc)
- [Cache in-memory in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/memory?view=aspnetcore-10.0) (doc)
- [Distributed caching in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/distributed?view=aspnetcore-10.0) (doc)
- [Caching overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/overview?view=aspnetcore-10.0) (doc)
- [Caching in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/caching) (doc)
