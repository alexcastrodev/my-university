---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

In Brazil, the comma separates the cents. In the United States, it separates the thousands. I read the same texts in the two configurations:

| Text | In `pt-BR` | In `en-US` |
|---|---|---|
| `10,5` | 10.5 | **105** |
| `1.234` | **1234** | 1.234 |

No error appeared. A price of ten and a half became one hundred and five. It is common to happen when the code leaves your computer, in Portuguese, and goes to a server in English.

## Use Cases

- An application in more than one language.
- Showing dates and numbers in the way that each person knows.
- Reading files with numbers without depending on the server.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### There are two settings

| Setting | Decides | Example |
|---|---|---|
| `CurrentCulture` | the **format** of numbers and dates | `1.234,50` or `1,234.50` |
| `CurrentUICulture` | the **language** of the texts | `Olá` or `Hello` |

A person can want texts in English with dates in the Brazilian format. I asked for `?culture=en-US&ui-culture=pt-BR` and received: `Olá, Ana! $1,234.50`.

### To read data, use the neutral one

```csharp
var price = decimal.Parse("10.5", CultureInfo.InvariantCulture);
```

`InvariantCulture` does not change from one server to another. Use it in files, in `ToString` of what will be read by a machine, and between systems. JSON already works like this alone.

### The culture does not convert money

I formatted the same number with `:C`:

```text
pt-BR   R$ 1.234,50
en-US   $1,234.50
de-DE   1.234,50 €
```

They look the same, but they are three different values! The format only changes the symbol. If the price is in euros, the symbol is always the euro. Keep the currency next to the value, and show that one:

```csharp
var brazil = CultureInfo.GetCultureInfo("pt-BR");
var text = order.Total.ToString("N2", brazil) + " " + order.Currency;   // 1.234,50 EUR
```

### Translating the texts

The texts stay in `.resx` files, one per language:

```text
Resources/SharedResource.resx       Hello = Hello, {0}!     (the default)
Resources/SharedResource.pt.resx    Hello = Olá, {0}!       (Portuguese)
```

```csharp
builder.Services.AddLocalization(o => o.ResourcesPath = "Resources");

var app = builder.Build();
app.UseRequestLocalization(o => o
    .SetDefaultCulture("en-US")
    .AddSupportedCultures("en-US", "pt-BR")
    .AddSupportedUICultures("en", "pt"));

app.MapGet("/hello", (IStringLocalizer<SharedResource> text) => text["Hello", "Ana"].Value);

app.Run();

public class SharedResource { }
```

`{0}` receives the first argument, `"Ana"`. `SharedResource` is an empty class: it only serves to give the name to the files.

If a text is missing in Portuguese, it uses the default one. If it does not exist in any, it shows the key itself, such as `Missing`, without an error. In the tests, check `text["Hello"].ResourceNotFound`.

### Who chooses the language?

In this order: `?culture=pt-BR` in the address, then a cookie, then the `Accept-Language` header, which the browser sends alone.

There is a trap. My first version accepted only `pt-BR` for the texts:

| The browser asks for | Only `pt-BR` | With `pt`, as in the example |
|---|---|---|
| `pt-BR` | Portuguese | Portuguese |
| `pt` | **English** | Portuguese |
| `pt-PT` | **English** | Portuguese |

.NET goes from the specific to the general (`pt-PT` to `pt`), never the opposite. So, for texts, use the language (`pt`). For formats, use the country (`pt-BR`): with `en` alone, the currency symbol became `¤`. And list each country you serve: for `pt-PT`, the text came in Portuguese, but the numbers continued in the American format, because `pt-PT` is not among the formats of the example.

### If only the key appears

My page showed `Hello`, and not `Hello, Ana!`. The name of the project (assembly) was different from the main namespace, and .NET did not find the file, without warning. With both equal, it worked. If you need different names, `[assembly: RootNamespace("Shop")]` tells which one it is.

### In a small container

Some images come without the data of the countries. Then, creating a culture gives an error:

```text
CultureNotFoundException: Only the invariant culture is supported
in globalization-invariant mode.
```

Use an image that brings the ICU library (the *chiseled* ones have a version with `-extra` in the name).

## Trade-offs

- **Start early.** Taking the texts out of a ready application is long and boring work.
- **Do not join pieces of sentences.** The order of the words changes in each language. Translate the whole sentence, with `{0}` in the middle.
- **For search engines, prefer the language in the address** (`/pt/products`). The same address with two languages confuses Google and the caches.

## Documentation Links

- [Globalization and localization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization?view=aspnetcore-10.0) (doc)
- [Strategies for selecting language and culture in a localized ASP.NET Core app, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization/select-language-culture?view=aspnetcore-10.0) (doc)
- [Provide localized resources for languages and cultures in an ASP.NET Core app, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization/provide-resources?view=aspnetcore-10.0) (doc)
- [Localization in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/localization) (doc)
- [.NET globalization and ICU, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/globalization-icu) (doc)
- [Globalization config settings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/globalization) (doc)
