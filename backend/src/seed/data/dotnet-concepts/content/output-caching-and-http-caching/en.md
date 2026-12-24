---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A bakery can make each bread at the time of the order, or leave some ready on the counter. The **output cache** is the counter: the whole answer is ready, and your code does not even run.

I made 100 requests at the same time to a page that takes 100 ms: the code ran **once**. After that, each answer took about 1 ms.

But look at this. A page greets the person by the name kept in a cookie, and I turned on the cache for it:

| Who opened | What they read |
|---|---|
| Ana | hello, ana |
| Bia, next | **hello, ana** |

The bread of the counter is equal for everybody. This lesson shows what can go to it.

## Use Cases

- A public page with a lot of access: products, news, prices.
- Protecting the database on a day of promotion.
- Making the cell phone download less.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### Two places to keep

| | Output cache | HTTP cache |
|---|---|---|
| Where the copy stays | on **your** server | in the **person's** browser |
| Who can erase it | you, at any time | nobody, before the deadline |
| Good for | saving work | saving internet |

You can use both together.

### On your server

```csharp
builder.Services.AddOutputCache(o =>
    o.AddPolicy("products", p => p
        .Expire(TimeSpan.FromMinutes(1))
        .SetVaryByQuery("page")
        .Tag("products")));

var app = builder.Build();
app.UseOutputCache();

app.MapGet("/products", (int? page, AppDbContext db) =>
        db.Products.OrderBy(p => p.Id).Skip((page ?? 0) * 20).Take(20).ToListAsync())
    .CacheOutput("products");
```

`SetVaryByQuery("page")` says: page 1 and page 2 are different breads. The other parameters are ignored, so nobody fills your memory with `?x=1`, `?x=2`...

### Erasing when it changes

```csharp
app.MapPost("/products", async (Product product, AppDbContext db, IOutputCacheStore cache, CancellationToken ct) =>
{
    db.Products.Add(product);
    await db.SaveChangesAsync(ct);
    await cache.EvictByTagAsync("products", ct);
    return Results.Created($"/products/{product.Id}", product);
});
```

### What it already refuses

By default, it does **not** keep:

- answers to a request with an `Authorization` header, or from a logged-in person;
- answers that create a cookie;
- anything other than GET and HEAD, or other than a 200.

It is a good protection, but it did not save Bia: her name came from a common cookie, which ASP.NET Core does not know is a login. The rule: if the page changes from person to person, do not use `CacheOutput` on it.

### In the browser

You give instructions by a header, `Cache-Control`:

| Value | It means |
|---|---|
| `public, max-age=3600` | keep it for 1 hour, and do not ask me |
| `private, no-cache` | keep it, but ask me before using |
| `no-store` | keep nothing |

The name `no-cache` deceives: it **does** keep. For bank data, use `no-store`.

### "Did it change?"

With `no-cache`, the browser asks whether its copy is still good. You answer by a version, the **ETag**:

```csharp
app.MapGet("/products/{id:int}", async (int id, HttpContext context, AppDbContext db) =>
{
    var product = await db.Products.FindAsync(id);
    if (product is null) return Results.NotFound();

    var version = $"\"{product.Version}\"";                 // changes when the product changes
    context.Response.Headers.ETag = version;
    context.Response.Headers.CacheControl = "private, no-cache";

    return context.Request.Headers.IfNoneMatch == version
        ? Results.StatusCode(304)
        : Results.Ok(product);
});
```

In my test, with an answer of 50,000 bytes:

| Request | Answer |
|---|---|
| The first | 200, 50,000 bytes |
| With the same version | **304, 0 bytes** |

It saves internet, but not work: your code ran, and went to the database.

### The older relative

You may find `UseResponseCaching` in old projects. Prefer the output cache: in the older one, any client turns off the cache by sending `Cache-Control: no-cache`. In the output cache, I sent this header and it continued working.

## Trade-offs

- **Each copy of the application has its own counter.** With several, there is a package to keep it in Redis: `Microsoft.AspNetCore.OutputCaching.StackExchangeRedis`.
- **A mistake in `max-age` has no return.** Whoever downloaded it stays with the old one until the end of the deadline. For files, put the version in the name.
- **If only a part of the page is slow**, keep only this part, with [HybridCache](caching-imemorycache-hybridcache-and-distributed).

## Documentation Links

- [Output caching middleware in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/output?view=aspnetcore-10.0) (doc)
- [Response caching in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/response?view=aspnetcore-10.0) (doc)
- [Response Caching Middleware in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/middleware?view=aspnetcore-10.0) (doc)
- [Overview of caching in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/overview?view=aspnetcore-10.0) (doc)
- [RFC 9111: HTTP Caching, IETF](https://www.rfc-editor.org/rfc/rfc9111.html) (doc)
