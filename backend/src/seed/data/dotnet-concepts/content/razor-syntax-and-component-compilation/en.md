---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

**Razor** is the way to write C# in the middle of HTML. A `@` says: "from here on, it is C#".

It also protects you. Somebody sent this comment to my page:

```html
<img src=x onerror="document.title='hacked'">
```

| How I showed it | What happened |
|---|---|
| `@comment` | The text appeared on the screen, and nothing more |
| `@((MarkupString)comment)` | The browser executed it, and the title became **hacked** |

`MarkupString` means "trust this, it is HTML". Never use it with what a user wrote.

## Use Cases

- Writing your first components.
- Understanding a strange error in a `.razor` file.
- Reviewing somebody's code, looking for security holes.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### A component

A component is a piece of the screen with a name. This is `Card.razor`:

```razor
<div class="card">
    <h2>@Title</h2>
    @ChildContent
</div>

@code {
    [Parameter, EditorRequired] public string? Title { get; set; }
    [Parameter] public RenderFragment? ChildContent { get; set; }
}
```

And this is somebody using it:

```razor
<Card Title="Order 42">
    <p>Total: @total.ToString("0.00")</p>
    @if (total > 100)
    {
        <strong>Free shipping</strong>
    }
</Card>

@code {
    private decimal total = 120;
}
```

- the name of the file becomes the name of the tag: `<Card>`;
- `[Parameter]` receives a value from outside;
- `ChildContent` receives what you put in the middle.

### Behind it, everything becomes a class

When compiling, `Card.razor` becomes a common C# class, `Card`. That is why:

- what is in `@code` are the fields and methods of this class;
- `@if` and `@foreach` are true C#, not a special language;
- you can put the code in a separate file, `Card.razor.cs`, with `public partial class Card`.

To see the generated class, put `<EmitCompilerGeneratedFiles>true</EmitCompilerGeneratedFiles>` in the project.

### The `@`

| You write | It appears |
|---|---|
| `@total` | the value |
| `@(price * 2)` | the result of the calculation. With spaces, it needs parentheses |
| `help@example.com` | the same text: it knows it is an e-mail |
| `@@home` | `@home` |

And `@* a comment *@` does not go to the browser. An HTML comment, `<!-- -->`, does.

### Trap 1: the wrong name does not give an error

I wrote `<Crad Title="x" />` instead of `<Card>`. The project compiled, with a warning, and the screen did not show the card:

```text
warning RZ10012: Found markup element with unexpected name 'Crad'.
```

And the name needs a capital letter: `<card>` is just an unknown tag of HTML. Turn this warning into an error, in the `.csproj`:

```xml
<WarningsAsErrors>$(WarningsAsErrors);RZ10012</WarningsAsErrors>
```

### Trap 2: the `for` and the click

```razor
@for (var i = 0; i < 3; i++)
{
    var index = i;
    <button @onclick="() => last = index">@index</button>
}
```

Without the line `var index = i`, the three buttons do the same: when somebody clicks, the `for` has already ended, and `i` is worth 3. With `foreach`, this does not happen.

.NET 11 began to warn about it, with `BL0014`. .NET 10 says nothing.

### Razor in two places

| File | Where |
|---|---|
| `.razor` | Blazor components, this lesson |
| `.cshtml` | Razor Pages and MVC |

The `@` is the same, but the rest is not. `@onclick` does not exist in `.cshtml`.

## Trade-offs

- **Too much C# in the middle of the HTML gets confusing.** If a calculation has more than one line, take it to a method.
- **Small components are easy to use again**, but do not divide too much: each one is another file to open.
- **If you really need to show HTML from users** (from a text editor, for example), clean it first with a library, such as `HtmlSanitizer`.

## Documentation Links

- [Razor syntax reference for ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/razor) (doc)
- [ASP.NET Core Razor components, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/) (doc)
- [ASP.NET Core Razor component rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/rendering) (doc)
- [ASP.NET Core Razor SDK, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/razor-pages/sdk) (doc)
- [ASP.NET Core Razor component generic type support, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/generic-type-support) (doc)
