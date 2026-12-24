---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

In a good restaurant, the waiter brings the bread and the water before the dish is ready. You are not left looking at an empty table. A page can do the same. My query takes 2 seconds:

| Page | Something appears in | Ready in |
|---|---|---|
| Common | 2.02 s | 2.02 s |
| With `[StreamRendering]` | **0.03 s** | 2.04 s |

It is one of three tricks that work in the **static** mode of Blazor, in which the server only sends the ready page:

1. sending the page in pieces;
2. changing pages without reloading everything;
3. sending a form without reloading everything.

## Use Cases

- A site, a store or a system of registrations, without the cost of the [interactive modes](blazor-render-modes-and-hosting-models).
- A page with one slow part.
- A form that returns error 400, or that arrives empty.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a real browser.

### 1. In pieces

```razor
@page "/report"
@attribute [StreamRendering]
@inject ReportService Reports

<h1>Sales</h1>
<p>@(total ?? "Loading...")</p>

@code {
    private string? total;

    protected override async Task OnInitializedAsync() => total = await Reports.TotalAsync();
}
```

The page goes out with "Loading...", and the total arrives after, in the same request.

There is one care: when the first piece leaves, the status 200 has already gone. If the query fails afterwards, you can no longer answer 404 or 500.

### 2. Changing pages

You do not need to do anything. When clicking on a link of the site, the script of Blazor fetches the new page and changes only what is different:

| | Enhanced link | Common link |
|---|---|---|
| Requests | 1 | 5 |
| JavaScript variables | continue | are lost |

And that is the trap: since the page did not reload, a script that runs "when the page loads" runs only **once**. The map of the second page does not appear. The solution:

```javascript
Blazor.addEventListener("enhancedload", () => startMap());
```

To turn this off on a link, use `data-enhance-nav="false"`.

### 3. Forms

```razor
@page "/contact"
@using System.ComponentModel.DataAnnotations

<EditForm Model="Input" FormName="contact" OnValidSubmit="Send" Enhance>
    <DataAnnotationsValidator />
    <InputText @bind-Value="Input!.Name" />
    <ValidationMessage For="() => Input!.Name" />
    <button type="submit">Send</button>
</EditForm>
<p>@message</p>

@code {
    [SupplyParameterFromForm] private ContactInput? Input { get; set; }
    private string? message;

    protected override void OnInitialized() => Input ??= new();
    private void Send() => message = $"Thank you, {Input!.Name}!";

    public class ContactInput
    {
        [Required, MinLength(2)] public string Name { get; set; } = "";
    }
}
```

- `FormName`: which form of the page was sent;
- `[SupplyParameterFromForm]`: fills the object with what came. The `??=` is necessary, because on the first visit nothing came;
- `Enhance`: sends without reloading. I typed one letter, saw the error message, corrected it, and the page never reloaded.

The validation runs on the **server**. It is slower than JavaScript, but nobody can skip it.

After saving something, send the person to another page, with `NavigationManager.NavigateTo("/thanks")`. Without this, an F5 sends the form again. Leave this line for last: since .NET 10, new projects continue running what comes after it.

### The error 400

Another site can try to send a form in the name of your user. Blazor refuses, with **400**. What changed is how it finds out:

| Request | .NET 10 | .NET 11 |
|---|---|---|
| Without the hidden token | 400 | 200 |
| Coming from another site | 400 | 400 |

In .NET 10, each form carries a hidden token. `EditForm` puts it alone. In a `<form>` written by hand, you need to put `<AntiforgeryToken />`, or you receive 400.

In .NET 11, new projects look at the header in which the browser says where the request came from. If your project still has `app.UseAntiforgery()`, it continues with the token.

## Trade-offs

- **There is no memory between two requests.** Each click is a new page. For a live filter, use an interactive piece.
- **Pieces make the page jump** when the data arrives. Reserve the space with CSS.
- **A proxy can hold the pieces** and deliver everything at the end. In nginx, look at `proxy_buffering`.

## Lab

In this lab you build a Blazor Web App that uses only static server-side rendering (no circuit, no WebAssembly) and see exactly what the server sends: plain HTML pages, a route parameter with a type constraint, a query string bound into a component, and an enhanced `EditForm` that posts with an antiforgery token, validates and follows Post/Redirect/Get. You receive the `BlazorSsrLab` project with five pages, and `Program.cs` registers only `AddRazorComponents()`, with no interactive render mode. The core idea is that plain HTML already works on its own and that the `blazor.web.js` script only adds enhanced navigation and forms on top.

**The scenario**

Today the home page is empty, the layout does not load the Blazor script, the order route has no constraint, the search page ignores the query string and the contact page is a plain form that Blazor does not handle.

- `Home.razor`, `Orders.razor`, `Search.razor`, `Contact.razor`, `Thanks.razor`: the pages, wrapped by `MainLayout.razor` and `App.razor`.
- `ContactModel.cs`: the form model, with `[Required(ErrorMessage = "Name is required")]` on `Name`.
- `Program.cs`: `AddRazorComponents`, `UseAntiforgery` and `MapRazorComponents<App>`.
- `SsrTests.cs`: calls the app in memory with `WebApplicationFactory` and checks the HTML, status codes and headers. No browser is involved.

**What you will do, step by step**

1. **Home as plain HTML (TODO-00).** In `Home.razor`, render `<h1>Home</h1>` and a paragraph with the render time (`<span id="stamp">` holding `DateTime.UtcNow.Ticks`). The test checks `text/html` and that the page references neither `blazor.server.js` nor `blazor.webassembly.js`.
2. **Load the script (TODO-01).** In `App.razor`, load `_framework/blazor.web.js`. The `<base href="/" />` is already there and the test checks both.
3. **Route constraint (TODO-02).** In `Orders.razor`, constrain the route to an integer: `/orders/42` shows `Order 42` and `/orders/abc` must return `404`.
4. **Query string (TODO-03).** In `Search.razor`, bind the `term` query string value into the `Term` parameter. `/search?term=blazor` shows `Results for: blazor`, and a value like `<b>` must come out encoded (`&lt;b&gt;`).
5. **Enhanced form (TODO-04).** In `Contact.razor`, replace the plain form with an `EditForm` with `FormName` `contact` and `Enhance`. The HTML must have `method="post"`, `data-enhance`, the hidden `_handler` field with value `contact`, the antiforgery token and an input `Model.Name`. Keep `DataAnnotationsValidator` and a `ValidationMessage`, and call `Submit` on a valid post.
6. **Bind the post and redirect (TODO-05).** Bind the posted form into `Model` with `[SupplyParameterFromForm]`. An empty name re-renders the page with `200` and `Name is required`. A valid name answers `302` to `/thanks?name=Ana` (Post/Redirect/Get), and that page shows `Thanks, Ana`.

**How you know you are done**

`dotnet test` is green. You should be able to explain what the server returns for each route and why the `EditForm` adds the antiforgery token by itself. The tests never execute `blazor.web.js`, so to see enhanced navigation and forms in the browser run `dotnet run --project src/BlazorSsrLab`, open the printed URL and watch the Network tab (one `fetch` per navigation instead of a full document reload).

**Optional challenges**

- **TODO-06:** the test `ShouldRejectPostWithoutAntiforgeryToken` (category `Bonus`) posts to `/contact` with the cookie but without the token field and expects `400`. There is no code to write: read `Program.cs`, find the line that makes the server reject that post and explain why the `EditForm` from TODO-04 adds the token for you.

**Prerequisites:** ASP.NET Core basics (routing, middleware, `WebApplicationFactory`), Razor components basics (`@page`, `[Parameter]`, `@code`) and the .NET 10 SDK (the tests use xUnit and `Microsoft.AspNetCore.Mvc.Testing`, restored from nuget.org).

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. To run only the required work, use `dotnet test --filter "Category!=Bonus"`. Each TODO is marked in a comment in the matching `.razor` file, and the red tests show what is still missing.

## Documentation Links

- [ASP.NET Core Blazor navigation, enhanced navigation and form handling, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/fundamentals/navigation) (doc)
- [ASP.NET Core Razor component rendering, streaming rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/rendering) (doc)
- [ASP.NET Core Blazor forms overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/) (doc)
- [ASP.NET Core Blazor render modes, static SSR, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/render-modes) (doc)
- [ASP.NET Core Blazor JavaScript with static server-side rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/javascript-interoperability/static-server-rendering) (doc)
