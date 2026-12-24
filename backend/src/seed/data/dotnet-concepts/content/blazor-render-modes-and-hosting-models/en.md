---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

With Blazor, you make web pages in C#, instead of JavaScript. But where does this C# run? You choose, for each component. If you do not choose, the server sends only the ready page, like a printed photo. A button in a photo does not work: that is why the click does nothing.

I opened the same page with one button in each mode:

| Mode | Downloaded | Does the button work? | Who runs the click |
|---|---|---|---|
| Static (the default) | 63 KB | **No** | nobody |
| `InteractiveServer` | 59 KB | Yes | the server |
| `InteractiveWebAssembly` | **2,216 KB** | Yes | the browser |
| `InteractiveAuto` | 2,209 KB | Yes | the server now, the browser on the next visit |

## Use Cases

- Understanding why a button does not answer.
- Choosing the mode of each page of your site.
- Discovering why a query to the database is done twice.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a real browser. The sizes are of an almost empty application, on .NET 10.

### Choosing the mode

```razor
@page "/counter"
@rendermode InteractiveServer

<button @onclick="() => count++">Clicks: @count</button>

@code {
    private int count;
}
```

The line `@rendermode` is what brings the button to life.

- **Static**: texts, articles, a product page. Fast, and good for Google. Forms work.
- **Server**: each click travels to the server by an open connection, and only the change comes back. Good for internal systems.
- **WebAssembly**: the browser downloads .NET and runs everything there. Good for whoever stays a long time on the page, or offline.
- **Auto**: uses the server on the first visit, while it downloads the rest. On the second, it ran in the browser.

Start with static, and turn on interactivity **only in the component** that needs it. A static page can have an interactive piece inside it:

```razor
<LikeButton @rendermode="InteractiveServer" />
```

Choose in only one place: if `LikeButton.razor` already has the `@rendermode` line, this does not compile (`RZ10024`).

The contrary does not work: inside an interactive component, everything is interactive.

### Your code runs twice

In the interactive modes, the server first sends a photo, so the screen does not stay blank. Then the component is born again, now alive. I drew a number in `OnInitialized`:

```text
in the photo       96269
now alive          43110
```

The number changed in front of the user. If it were a query to the database, there would be two.

The solution is to pass the value from the photo to the living component:

```razor
@page "/products"
@rendermode InteractiveServer
@inject ProductService Catalog

@foreach (var product in Items ?? [])
{
    <p>@product</p>
}

@code {
    [PersistentState] public List<string>? Items { get; set; }

    protected override async Task OnInitializedAsync() =>
        Items ??= await Catalog.ListAsync();
}
```

With `[PersistentState]`, the number was the same in the two: `12166` and `12166`.

Do not use this attribute in a component placed on a page without a mode: I received an **error 500** (`The registered callback PersistProperty must be associated with a component or define an explicit render mode`).

Another way out is to turn off the photo, with `@rendermode @(new InteractiveServerRenderMode(prerender: false))`. Then the code runs only once, but the page begins blank.

### In WebAssembly, the browser is not the server

The code goes to the computer of the customer. So:

- never put passwords or keys in it: anybody can read them;
- it does not reach your database. It asks for the data by an API;
- the component stays in the `.Client` project, which is the one the browser downloads.

And because of the photo, the same component also runs **once on the server**. A service registered only in `.Client` gives an error there. Register it in the two projects.

### In Server, each tab has a cost

Each open tab keeps a connection and the data of the screen in the memory of the server. If the connection drops for a long time, this data can be lost. Save what matters in the database, and not in a variable.

## Trade-offs

- **Server is the simplest to write**, but it does not work without internet, and each click waits for the trip to the server.
- **WebAssembly takes the weight off your server**, and puts it on the first visit: 2 MB in an empty application.
- **Auto joins the two, and also the two problems**: the component has to work in both places. Use it only if you need it.

## Documentation Links

- [ASP.NET Core Blazor render modes, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/render-modes) (doc)
- [ASP.NET Core Blazor hosting models, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/hosting-models) (doc)
- [Prerender ASP.NET Core Razor components, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/prerender) (doc)
- [Blazor prerendered state persistence, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/state-management/prerendered-state-persistence) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
