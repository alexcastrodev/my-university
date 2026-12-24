---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

My page has a slow piece, of 300 ms. I put it in the cache with the new `CacheView` of .NET 11. Then three people entered:

| Who entered | Without `VaryByUser` | With `VaryByUser` |
|---|---|---|
| Ana | Hello, Ana! | Hello, Ana! |
| Bruno | **Hello, Ana!** | Hello, Bruno! |
| Ana again | Hello, Ana! (2 ms) | Hello, Ana! (3 ms) |

The cache is a photo on the wall: everybody who passes sees the same one. If the photo has the name of somebody, each person needs their own.

A static page forgets everything when it finishes. This lesson shows where to keep what cannot be forgotten.

## Use Cases

- Showing "it was saved" after sending a form.
- Keeping a cart or the steps of a registration.
- Not calculating an expensive piece again for each visit.

## Deep Dive

I ran everything on .NET 11.0.1. The three resources below **do not exist on .NET 10**.

### Which place to use?

| What you need to keep | Where |
|---|---|
| A filter, or the page of a list | In the address: `?page=2` |
| A message that appears once | TempData |
| A cart, until the person leaves | Session |
| A slow piece, equal for many people | `CacheView` |
| Something that cannot be lost | The database |

Start with the address. It is the simplest one, and the person can send the link to somebody. See [routes](blazor-routing-layouts-and-navigation).

### TempData: a message for the next page

After saving, it is good to send the person to another address. Without this, an F5 sends the form again. But then the message is lost on the way. TempData is a note that goes together:

```razor
@page "/flash"
@inject NavigationManager Navigation

<p>@shown</p>

<EditForm Model="Form" FormName="flash" OnValidSubmit="Save">
    <InputText @bind-Value="Form!.Name" />
    <button type="submit">Save</button>
</EditForm>

@code {
    [SupplyParameterFromTempData] private string? Message { get; set; }
    [SupplyParameterFromForm] private NameForm? Form { get; set; }
    private string? shown;

    protected override void OnInitialized()
    {
        Form ??= new();
        shown = Message;
        Message = null;
    }

    private void Save()
    {
        Message = $"{Form!.Name} was saved.";
        Navigation.NavigateTo("flash");
    }

    private class NameForm { public string? Name { get; set; } }
}
```

The note goes in an encrypted cookie. I tested sending "Ana" and opening the page three times:

| | With `Message = null` | Without this line |
|---|---|---|
| 1st visit | Ana was saved. | Ana was saved. |
| 2nd visit | (nothing) | Ana was saved. |
| 3rd visit | (nothing) | **Ana was saved.** |

Reading does **not** erase it. It is you who throw the note away.

A cookie is small, and goes in every request. Keep a short sentence in it, and never a list.

### Session: a drawer for each visitor

```csharp
builder.Services.AddDistributedMemoryCache();
builder.Services.AddSession();

var app = builder.Build();
app.UseSession();
```

```razor
[SupplyParameterFromSession] private string? Items { get; set; }

private void Add() => Items = Items is null ? Form!.Item : $"{Items}, {Form!.Item}";
```

I added `apple` and then `pear`, and the page showed `apple, pear`. Another browser saw it empty.

The browser keeps only a number, and the data stays on the server. So:

- with `AddDistributedMemoryCache`, a restart erases all the carts;
- with two servers, each one has its own drawers, and the cart appears and disappears. Then, use Redis;
- it has an expiration time. An important cart goes in the database.

### CacheView: a piece of the page already ready

```razor
<CacheView VaryByUser="true" ExpiresAfter="TimeSpan.FromMinutes(5)">
    <p>Hello, @HttpContext?.User.Identity?.Name!</p>
    <MonthlySummary />
</CacheView>

@code {
    [CascadingParameter] private HttpContext? HttpContext { get; set; }
}
```

Always ask: **"does this piece change according to what?"** And say it:

| It changes with | Use |
|---|---|
| Who is logged in | `VaryByUser="true"` |
| Something in the address | `VaryByQuery="category"` |
| The language | `VaryByCulture="true"` |

With `VaryByQuery`, `?category=a` and `?category=b` each had their own copy, and the second visit to `a` did not calculate anything.

And inside it, do not put forms or anything secret.

### And on .NET 10?

- Message: go to `?saved=true`, and the page decides the sentence.
- Session: use `HttpContext.Session` directly.
- Cache: keep **the data** in the cache, and not the HTML. See [caching](caching-imemorycache-hybridcache-and-distributed).

## Trade-offs

- **Each of these places makes the page a little harder to understand.** What is in the address, you see. What is in the session, you do not.
- **`CacheView` shows old data until the time ends.** Choose the time by asking: "for how long can this be wrong?"
- **An interactive page does not need this for its state.** It lives while it is open, and keeps things in common variables.

## Lab

In this lab you build a Blazor Web App that uses only static server-side rendering and keeps state across requests in three ways: a flash message through TempData after a Post/Redirect/Get, a cart in the session, and a news block cached by `CacheView` per query string value. The tests call the app in memory with `WebApplicationFactory`, keep one cookie jar per `HttpClient` (one browser each) and read the HTML and the `Set-Cookie` headers. No browser is involved. The lab targets `net11.0` and needs the .NET 11 SDK.

**What you will do, step by step**

1. **Flash message (TODO-00).** In `Flash.razor`, supply `Message` from TempData so `GET /flash` shows `saved hello` once after the POST.
2. **One browser, one message (TODO-01).** A second client must not see it.
3. **Cart in the session (TODO-02).** In `Cart.razor` supply `Items` from the session and register session in `Program.cs`.
4. **Cached block (TODO-03).** In `News.razor`, wrap the block in `CacheView` varying by `category`.
5. **Base path (TODO-04).** In `App.razor`, emit `<base href="/" />` with `BasePath`.
6. **Bonus.** Read `ShouldStoreTempDataInSessionWhenConfigured` and find the option that moves TempData to the session.

**How you know you are done:** `dotnet test` is green. **Prerequisites:** static SSR basics and the .NET 11 SDK (xUnit, `Microsoft.AspNetCore.Mvc.Testing` 11.0.0). **How to run it:** clone the repository, go into the lab folder and run `dotnet test`; use `--filter "Category!=Bonus"` for the required part.

## Documentation Links

- [What's new in ASP.NET Core 11, Blazor, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11?view=aspnetcore-11.0) (doc)
- [ASP.NET Core Blazor state management, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/state-management/) (doc)
- [Session and state management in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/app-state) (doc)
- [ASP.NET Core Blazor forms overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/) (doc)
