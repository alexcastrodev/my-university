---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I wrote this link in a page:

```html
<a asp-page="/Items/Index">Items</a>
```

And the browser received exactly this, with `asp-page` and without `href`. When clicking, nothing happens. There was no error, neither when compiling nor when running.

One line was missing in another file. `asp-page` is a **tag helper**: an attribute that the server exchanges for real HTML. Without the import, it is only text.

**Razor Pages** makes sites where each page is an HTML file with its class. This lesson shows how to use it.

## Use Cases

- An internal system, with many forms.
- A site that works without JavaScript.
- Giving maintenance to a site that already uses it.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### A page has two files

The HTML, in `Pages/Items/Index.cshtml`:

```html
@page "{id:int?}"
@model IndexModel

<form method="post">
    <input asp-for="Input.Name" />
    <span asp-validation-for="Input.Name"></span>
    <button>Save</button>
    <button asp-page-handler="Delete" asp-route-id="1">Delete</button>
</form>
```

And the class, in `Index.cshtml.cs`:

```csharp
public class ItemInput
{
    [Required, StringLength(20, MinimumLength = 3)] public string? Name { get; set; }
}

public class IndexModel(Store store) : PageModel
{
    [BindProperty] public ItemInput Input { get; set; } = new();
    public IReadOnlyList<Item> Items { get; private set; } = [];

    public void OnGet() => Items = store.All();                  // GET /Items

    public IActionResult OnPost()                                // POST /Items
    {
        if (!ModelState.IsValid) { Items = store.All(); return Page(); }
        store.Add(Input.Name!);
        return RedirectToPage();
    }

    public IActionResult OnPostDelete(int id)                    // POST /Items/1?handler=Delete
    {
        store.Remove(id);
        return RedirectToPage(new { id = (int?)null });
    }
}
```

The address comes from the folder: `Pages/Items/Index` is `/Items`.

### What the tag helper writes

```html
<input asp-for="Input.Name" />

<input type="text" id="Input_Name" name="Input.Name" value="" maxlength="20"
       data-val="true" data-val-required="The Name field is required." ... />
```

The name, the type and the rules came from the class. If you rename the property, the page does not compile, instead of failing in silence.

The import stays in `Pages/_ViewImports.cshtml`, and is valid for that folder and the ones below:

```html
@addTagHelper *, Microsoft.AspNetCore.Mvc.TagHelpers
```

If a new area has no `_ViewImports`, the links in it stop working, like mine.

### Forms already come protected

| POST | Answer |
|---|---|
| Without the token of the page | **400** |
| With the token, name with 1 letter | 200, the page with the message |
| With the token, valid | 302, goes to the next page |

The `<form method="post">` receives a hidden token, which prevents [another site](csrf-protection-antiforgery-tokens-and-fetch-metadata) from sending the form for the user. If you received a 400 without an explanation, it is almost always this.

The 302 at the end is on purpose: without it, F5 would send the form again.

### Three surprises

1. **`[BindProperty]` does not read the URL.** In a GET, `?Input.Name=hi` was ignored. Use `[BindProperty(SupportsGet = true)]`.
2. **The wrong name of a handler gives no error.** `?handler=Nope` ran `OnPost`.
3. **`RedirectToPage()` keeps the number of the address.** After deleting the item 1, I went to `/Items/1`. This is why the example has `id = null`.

### Pieces that repeat

| You need | Use |
|---|---|
| Only HTML, with data that the page already has | Partial: `<partial name="_Card" />` |
| HTML that looks for its own data | **View component** |
| Changing one tag | A tag helper of yours |

```csharp
public class CartViewComponent(ICart cart) : ViewComponent
{
    public string Invoke(string label = "items") => $"{cart.Count} {label}";
}
```

```html
@addTagHelper *, MyProject
<vc:cart label="products"></vc:cart>
```

### Should I start a new site with this?

For new interfaces, Microsoft recommends **Blazor**, which has components. Razor Pages continues with support, and is simpler when the site is almost only forms and lists.

## Trade-offs

- **Each click loads the entire page.** For something very interactive, use Blazor or a front end in JavaScript.
- **The validation in the browser depends on jQuery**, which comes in the template. Without it, only the one on the server works, and this is the one that protects.
- **Silent mistakes**: open the page and look at the HTML generated, or write a test that looks for the `href`.

## Documentation Links

- [Introduction to Razor Pages in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/razor-pages/?view=aspnetcore-10.0) (doc)
- [Tag Helpers in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/tag-helpers/intro?view=aspnetcore-10.0) (doc)
- [Author Tag Helpers in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/tag-helpers/authoring?view=aspnetcore-10.0) (doc)
- [View components in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/view-components?view=aspnetcore-10.0) (doc)
- [Partial views in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/partial?view=aspnetcore-10.0) (doc)
- [Layout in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/layout?view=aspnetcore-10.0) (doc)
- [Prevent Cross-Site Request Forgery (XSRF/CSRF) attacks in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery?view=aspnetcore-10.0) (doc)
- [Razor file compilation in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/view-compilation?view=aspnetcore-10.0) (doc)
- [ASP.NET Core Razor SDK, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/razor-pages/sdk?view=aspnetcore-10.0) (doc)
- [Choose an ASP.NET Core web UI, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/choose-web-ui?view=aspnetcore-10.0) (doc)
- [Model validation in ASP.NET Core MVC and Razor Pages, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/validation?view=aspnetcore-10.0) (doc)
