---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The address of a page is something the user can change. They erase a letter, copy half of it, make up a number. Your page has to survive this. I called two pages with bad values:

| Address | Answer |
|---|---|
| `/orders/abc`, with `{Id:int}` in the route | 404, page not found |
| `/products?page=abc`, received as `int` | **500, server error** |

The first one is right. The second fills your log with errors that are not yours.

## Use Cases

- Creating pages with an address such as `/orders/42`.
- Receiving filters and page numbers by the address.
- Giving the admin area its own menu.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### A page and its value

```razor
@page "/orders/{Id:int}"
@inject OrderService Orders
@inject NavigationManager Nav

<h1>Order @Id</h1>
<p>@order</p>

@code {
    [Parameter] public int Id { get; set; }
    private string? order;

    protected override async Task OnParametersSetAsync()
    {
        order = await Orders.FindAsync(Id);
        if (order is null)
            Nav.NotFound();
    }
}
```

`@page` gives the address. `{Id:int}` only accepts a whole number: `/orders/42` opened, and `/orders/abc` gave 404 without even touching your code.

| Route | Accepts |
|---|---|
| `/orders/{Id:int}` | only a number |
| `/files/{*Path}` | everything that comes after, with the slashes |
| `/hello/{Name?}` | with or without a name |

### Values after the `?`

```razor
@page "/products"

<p>Page @Page</p>

@code {
    [SupplyParameterFromQuery(Name = "page")] public string? PageText { get; set; }

    private int Page => int.TryParse(PageText, out var number) && number > 0 ? number : 1;
}
```

Receive it as a **text**, and convert it yourself. If you declare the property as `int`, `?page=abc` gives the 500 from the table.

### When it does not exist

The order 999 has the right format, but does not exist. `Nav.NotFound()` answers with **404** and shows the page `NotFound.razor`.

Do not only write "order not found" on a normal page: the status would be 200, and Google would keep an empty page.

### Load the data in the right place

Look at the example: the search is in `OnParametersSetAsync`, and not in `OnInitializedAsync`. If the whole application is interactive, when going from `/orders/1` to `/orders/2` Blazor can use the same component again. `OnInitialized` does not run again, and the screen continues with order 1.

### The menu that lights up

```razor
<NavLink href="" Match="NavLinkMatch.All">Home</NavLink>
<NavLink href="products">Products</NavLink>
```

`NavLink` is a link that receives the `active` class when you are on that page. Without `Match`, it lights up for everything that **begins** with that address. I put the `Home` link without `Match`, and it stayed lit on all the pages: every address begins with the empty one.

### Layouts: the frame

The **layout** is what repeats around the pages: header, menu, footer. `@Body` is the place of the page. One can be inside another:

```razor
@inherits LayoutComponentBase
@layout MainLayout

<nav><NavLink href="admin/users">Users</NavLink></nav>
@Body
```

To use it in a whole folder, create an `_Imports.razor` in it, with one line: `@layout AdminLayout`.

But a layout is not a lock. To protect the pages, put `@attribute [Authorize]` in the same `_Imports.razor`.

### Going to another page by the code

```csharp
Nav.NavigateTo("/orders/42");
var next = Nav.GetUriWithQueryParameter("page", Page + 1);
```

The second line changes only `page` and keeps the other filters of the address.

## Trade-offs

- **The address is a promise.** People save it and send it to others. If you change it, redirect the old one.
- **A page can have several `@page` lines.** Practical in a migration, but choose one as the official one, because of Google.
- **Leave filters in the address**, and not in a variable. This way, F5 and the "back" button work.

## Documentation Links

- [ASP.NET Core Blazor routing and navigation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/fundamentals/routing) (doc)
- [ASP.NET Core Blazor navigation, NavigationManager and NavLink, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/fundamentals/navigation) (doc)
- [ASP.NET Core Blazor layouts, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/layouts) (doc)
- [What's new in ASP.NET Core 10, Blazor NotFound handling, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Handle errors in ASP.NET Core, status code pages re-execution, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling) (doc)
