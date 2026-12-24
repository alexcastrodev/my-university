---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A window shows only a piece of the street. You do not need the whole street in your living room to see it pass. A long list on the screen can do the same. With 10,000 products in the database:

| Page | Lines created | Sent to the browser |
|---|---|---|
| Common, with `@foreach` | 10,000 | 3,314 KB |
| With `Virtualize` | **18** | 226 KB |
| Table with pages of 10 | 10 | 240 KB |

In the second one, the user scrolls normally, as if everything were there. I went to the middle of the list, and it showed product 4,997, searching only for 18 lines.

## Use Cases

- A table of products, orders or customers, with order and pages.
- A long list that the user scrolls, such as a history.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a real browser and SQLite. The numbers of the table are from .NET 10. On .NET 11, `Virtualize` keeps more lines ready outside the screen: it was 42, and 278 KB.

### QuickGrid: a table with pages

```bash
dotnet add package Microsoft.AspNetCore.Components.QuickGrid.EntityFrameworkAdapter
```

```csharp
builder.Services.AddQuickGridEntityFrameworkAdapter();
```

```razor
@page "/products"
@rendermode InteractiveServer
@using Microsoft.AspNetCore.Components.QuickGrid
@inject ShopDb Db

<QuickGrid Items="Db.Products" Pagination="pages">
    <PropertyColumn Property="p => p.Name" Sortable="true" IsDefaultSortColumn="true" />
    <PropertyColumn Property="p => p.Price" Sortable="true" Format="0.00" />
</QuickGrid>
<Paginator State="pages" />

@code {
    private readonly PaginationState pages = new() { ItemsPerPage = 10 };
}
```

It looks like it loads everything, but look at the query it made:

```sql
SELECT "p"."Id", "p"."Name", "p"."Price" FROM "Products" AS "p"
ORDER BY "p"."Name" LIMIT 10 OFFSET 0
```

The page and the order went to the database. It also makes a `COUNT`, to know how many pages there are.

This `ORDER BY` only exists because of `IsDefaultSortColumn`. When I took it out, the query went without any order. Then, the database can deliver the lines in the order it wants, and the same product can appear on two pages. Always choose an initial column.

The `ShopDb` injected here lives as long as the page. For a screen that only reads, with one table, it works. If there are others, use [the factory](blazor-data-access-and-streaming-rendering).

### What changed in .NET 11

On a page **without** a render mode, I clicked on "next page":

| Version | Result |
|---|---|
| .NET 10 | Nothing happened |
| .NET 11 | It went to `?page=2`, and showed product 11 |

In 11, the buttons became links, and the page and the order stay in the address. The user can save it, send it to somebody, and go back with the browser. If you have CSS or tests that look for buttons in the header, review them.

### Virtualize: a long list

```razor
@page "/all-products"
@rendermode InteractiveServer
@using Microsoft.AspNetCore.Components.Web.Virtualization
@using Microsoft.EntityFrameworkCore
@inject IDbContextFactory<ShopDb> Factory

<div style="height: 500px; overflow-y: auto">
    <Virtualize Context="product" ItemsProvider="LoadAsync" ItemSize="50">
        <div style="height: 50px">@product.Name</div>
    </Virtualize>
</div>

@code {
    private async ValueTask<ItemsProviderResult<Product>> LoadAsync(ItemsProviderRequest request)
    {
        await using var db = await Factory.CreateDbContextAsync(request.CancellationToken);
        var total = await db.Products.CountAsync(request.CancellationToken);
        var items = await db.Products.AsNoTracking().OrderBy(p => p.Id)
            .Skip(request.StartIndex).Take(request.Count)
            .ToListAsync(request.CancellationToken);
        return new ItemsProviderResult<Product>(items, total);
    }
}
```

Three cares:

- the box needs a **fixed height**, with a scroll bar. Without it, there is no window;
- `ItemSize` is the height of each line, in pixels. If it is wrong, the scroll bar jumps;
- the query needs an `OrderBy`.

On .NET 11, the compiler warns (`BL0011`) and asks for an `ItemComparer`, which says when two items are the same.

### Pages or scroll?

| Pages (`QuickGrid`) | Scroll (`Virtualize`) |
|---|---|
| Looking for something, comparing, printing | Following a history, a conversation |
| The user knows where they are: "page 3" | It is faster to look quickly |

In doubt, prefer pages. With `Virtualize`, the Ctrl+F of the browser finds only the 18 lines that exist.

## Trade-offs

- **Very distant pages are slow.** `OFFSET 900000` makes the database read and throw away 900,000 lines. Offer a good filter, so nobody needs to go there.
- **The `COUNT` also costs**, in a table with millions of lines.
- **QuickGrid is simple on purpose.** For editing in the cell, grouping or exporting, look for a commercial component or another library.

## Lab

In this lab you build a Blazor Web App page with `QuickGrid` (paging and sorting kept in the URL, over an `IQueryable` and over an `ItemsProvider`) and a `Virtualize` feed. The tests use `WebApplicationFactory` for the HTML of the static pages (rows and links) and bUnit 2.15.2 for the components. The lab targets `net11.0` and needs the .NET 11 SDK.

**What you will do, step by step**

1. **Paginated, sortable grid (TODO-00).** In `Products.razor`, add 5 items per page, a `Paginator`, sortable columns and a default sort by name.
2. **Page and sort from the URL (TODO-01).** `?page=2&sort=Name&direction=desc` shows `Name18` to `Name14`.
3. **Links (TODO-02).** Headers and pager are anchors with the expected hrefs.
4. **ItemsProvider (TODO-03).** In `Remote.razor`, ask the service for the requested slice only.
5. **Virtualize (TODO-04).** In `Feed.razor`, render a window of 10,000 items.
6. **bUnit (TODO-05).** The grid test needs `WaitForAssertion`; read why.

**How you know you are done:** `dotnet test` is green. **Prerequisites:** Blazor components and static SSR basics, xUnit, bUnit and the .NET 11 SDK. **How to run it:** clone the repository, go into the lab folder and run `dotnet test`.

## Documentation Links

- [ASP.NET Core Blazor QuickGrid component, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/quickgrid) (doc)
- [ASP.NET Core Razor component virtualization, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/virtualization) (doc)
- [What's new in ASP.NET Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11?view=aspnetcore-11.0) (doc)
- [Breaking change: QuickGrid controls render as links, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/11/quickgrid-controls-render-as-links) (doc)
- [bUnit documentation](https://bunit.dev/docs/getting-started/) (doc)
