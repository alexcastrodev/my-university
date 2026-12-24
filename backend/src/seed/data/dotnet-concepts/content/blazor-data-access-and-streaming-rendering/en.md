---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I put a "refresh" button that reads the price in the database. Then another person changed the price from 1 to 2:

| How the component gets to the database | After clicking on refresh |
|---|---|
| `@inject ShopDb` | **1** (the old one) |
| `IDbContextFactory` | 2 |

The reason: in an API, the `DbContext` lives for one request, a few milliseconds. In a Blazor `InteractiveServer` component, it lives **as long as the page stays open**. And it keeps what it has already read, like somebody who writes the price on a piece of paper and never looks at the shelf again.

## Use Cases

- Reading and writing in the database from an interactive page.
- Solving the error `A second operation was started on this context`.
- Using the same component in the server and in WebAssembly.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a real browser and SQLite.

### The factory

```csharp
builder.Services.AddDbContextFactory<ShopDb>(o => o.UseSqlite("Data Source=shop.db"));
```

```razor
@page "/prices"
@rendermode InteractiveServer
@using Microsoft.EntityFrameworkCore
@inject IDbContextFactory<ShopDb> Factory

<button @onclick="LoadAsync" disabled="@busy">Refresh</button>
<p>@(price?.ToString() ?? "Loading...")</p>

@code {
    private decimal? price;
    private bool busy;

    protected override Task OnInitializedAsync() => LoadAsync();

    private async Task LoadAsync()
    {
        if (busy) return;
        busy = true;
        try
        {
            await using var db = await Factory.CreateDbContextAsync();
            price = await db.Products.Where(p => p.Id == 1).Select(p => p.Price).SingleAsync();
        }
        finally
        {
            busy = false;
        }
    }
}
```

`IDbContextFactory` delivers a new `DbContext` each time you ask. You use it, and throw it away at the end, with `await using`. Creating one is cheap.

The `busy` variable avoids the double click, which would start two searches.

### The second problem

A `DbContext` does only one thing at a time. And on a page, several things happen together: two components loading, a timer, a click. I made 8 queries at the same time:

| | Result |
|---|---|
| All in the same `DbContext` | `A second operation was started on this context instance before a previous operation completed` |
| Each one with its own, from the factory | The 8 worked |

### On a static page, you can inject directly

Without a render mode, the page lives for one request, as in an API. There, `@inject ShopDb` is right.

To have both, register the factory and also this line:

```csharp
builder.Services.AddScoped(sp =>
    sp.GetRequiredService<IDbContextFactory<ShopDb>>().CreateDbContext());
```

### The query that runs twice

An interactive page is drawn first as a "photo", and then again, alive. Each one makes its query. To use the result of the first one in the second, see `[PersistentState]` in [the render modes](blazor-render-modes-and-hosting-models).

Be careful in WebAssembly: this data goes inside the page, and anybody can read it.

If the query is slow, and the page is static, use `[StreamRendering]`: [the page appears before the data](blazor-static-ssr-and-enhanced-navigation).

### In WebAssembly there is no database

The component runs on the computer of the customer. If it could reach your database, the password would have to be there, for everybody to see. It asks for the data by an API.

To use the same component in both places, hide where the data comes from:

```csharp
public interface IProductReader
{
    Task<List<ProductItem>> ListAsync(CancellationToken ct);
}

public record ProductItem(int Id, string Name, decimal Price);

public class DbProductReader(IDbContextFactory<ShopDb> factory) : IProductReader
{
    public async Task<List<ProductItem>> ListAsync(CancellationToken ct)
    {
        await using var db = await factory.CreateDbContextAsync(ct);
        return await db.Products.OrderBy(p => p.Name).Take(50)
            .Select(p => new ProductItem(p.Id, p.Name, p.Price)).ToListAsync(ct);
    }
}

public class HttpProductReader(HttpClient http) : IProductReader
{
    public async Task<List<ProductItem>> ListAsync(CancellationToken ct) =>
        await http.GetFromJsonAsync<List<ProductItem>>("api/products", ct) ?? [];
}
```

On the server, register `DbProductReader`. In the `.Client` project, register `HttpProductReader`. The component asks for an `IProductReader`, and does not know which one it received.

The route `/api/products` needs its own check of who is asking. Anybody can call it, without passing through your screen.

## Trade-offs

- **For an edit screen with several steps**, you can keep one `DbContext` in the component, created by the factory, and close it in `Dispose`. It is a choice, and not an accident.
- **`AsNoTracking` would solve the old price, but not the second error.** The factory solves both.
- **Do not load everything.** The data of each open page stays in the memory of the server. Use `Take`, and see [large tables](blazor-quickgrid-and-virtualize).

## Lab

In this lab you get a small Blazor Web App that lists products from an in-memory SQLite database, but with data access not wired up. Your job is to register the `DbContext` factory, implement the read service and make the `/products` page deliver a placeholder first and the data later. The core idea is to feel in practice the safe way to read a database from Blazor: one short-lived `DbContext` per operation through `IDbContextFactory<T>`, read-only queries without change tracking, and `[StreamRendering]` so the browser does not sit waiting for the query.

**The scenario**

Two pages show the same product list: `/products` should stream, and `/products-plain` is the contrast, which waits for the data before sending anything. To control slowness without any delay, the pages await an `ILoadGate` before querying. In production it completes immediately (`ImmediateGate`); the tests replace it with a gate they hold closed.

- `Program.cs`: starts the in-memory SQLite (shared-cache, with a "keeper" connection in DI so the database does not vanish) and seeds three products.
- `ProductService.cs`: `IProductService` and `DbProductService`, which receives an `IDbContextFactory<ShopContext>`.
- `Components/Pages/Products.razor`: the page that should stream.
- `Components/Pages/ProductsPlain.razor`: the same page without `[StreamRendering]`, already done, only for comparison.
- `Models.cs`: `Product`, `ShopContext` and the `ILoadGate`.

The tests run the whole app in memory with `WebApplicationFactory<Program>`.

**What you will do, step by step**

1. **Register data access (TODO-00).** In `Program.cs`, use `AddDbContextFactory` with `UseSqlite(connectionString)` and register `IProductService` as `DbProductService` (scoped).
2. **Read with one context per call (TODO-01).** In `ListAsync`, create a context from the factory for this call only (and dispose it), use `AsNoTracking` and return the products ordered by name.
3. **Run overlapping queries (TODO-02).** In `CountConcurrentlyAsync`, start the requested number of queries with `Task.Run` and `Task.WhenAll`, each one creating its own context. A `DbContext` is not thread safe, and that is exactly why each query needs its own.
4. **Load in the page (TODO-03).** In `Products.razor`, in `OnInitializedAsync`, `await Gate.WaitAsync()` and then `items = await Service.ListAsync()`.
5. **Turn on streaming (TODO-04).** Put `@attribute [StreamRendering]` on `Products.razor`. The first flush must contain `Loading...` and the data arrives later in the same response as a streaming update (`blazor-ssr` markup).
6. **Expose the JSON (TODO-05).** In `Program.cs`, expose `IProductService.ListAsync` as `GET /api/products`, the shape a WebAssembly client would call, since it cannot reach the database.

**How you know you are done**

`dotnet test` is all green. You should be able to explain the difference between `/products` and `/products-plain` in what reaches the browser and when, and why each parallel query needs its own context. The streaming test has a 15 second watchdog: if TODO-04 is missing it fails there instead of hanging, and a correct solution never waits for it.

**Optional challenges**

- **TODO-06:** implement `RenameAsync`: load the product, change the name and save inside one short-lived context, returning `false` for an unknown id.
- **TODO-07 (no test):** in a scratch test or console app, inject a single `ShopContext` and run eight overlapping `CountAsync` calls with `Task.Run`. You will usually see the `InvalidOperationException` about a second operation on the same context (not guaranteed with SQLite). Then switch to the factory. What does `AsNoTracking` change here, and what does it not change?

**Prerequisites:** C# with async/await, basic EF Core (`DbContext`, `DbSet`, LINQ), Razor components and the lifecycle (`OnInitializedAsync`), DI lifetimes and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The project compiles in the starter state, and the tests fail until you complete the TODOs marked in comments in `Program.cs`, `ProductService.cs` and `Products.razor`.

## Documentation Links

- [ASP.NET Core Blazor with Entity Framework Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/blazor-ef-core) (doc)
- [ASP.NET Core Blazor prerendered state persistence, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/state-management/prerendered-state-persistence) (doc)
- [ASP.NET Core Razor component rendering, streaming rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/rendering) (doc)
- [Using a DbContext factory, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/dbcontext-configuration/#use-a-dbcontext-factory) (doc)
- [DbContext lifetime, configuration, and initialization, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/dbcontext-configuration/) (doc)
