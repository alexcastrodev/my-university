---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I put a password in the `appsettings.json` of a Blazor WebAssembly project. Then I opened this address in the browser, without logging in:

```text
https://my-site/appsettings.json

{"Secret":"my-password"}
```

It was all there. In WebAssembly, your program goes **to the house of the customer**. Everything that goes in the box can be opened: the configuration, and even the C# code.

This changes three things: where the secrets stay, how you call the API, and the size of the box.

## Use Cases

- Making a client in Blazor WebAssembly that talks to an API.
- Understanding the error `TypeError: Failed to fetch`.
- Making the first load lighter.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a real browser, a site on one port and the API on another.

### Rule 1: no secret on the client

Password, key, connection string: only on the server. If you need to call a paid service with a key, **your** API makes the call.

And hiding a button is not security. The check of "can this person do it?" stays in the API. See [authentication and authorization](authentication-and-authorization-fundamentals).

### Calling the API

```bash
dotnet add package Microsoft.Extensions.Http
```

```csharp
builder.Services.AddHttpClient("shop", client =>
    client.BaseAddress = new Uri("https://api.shop.com"));
```

```razor
@page "/products"
@inject IHttpClientFactory Factory

@if (error is not null)
{
    <p>@error</p>
}
else if (products is null)
{
    <p>Loading...</p>
}
else
{
    foreach (var product in products)
    {
        <p>@product.Name</p>
    }
}

@code {
    private record Product(int Id, string Name);
    private List<Product>? products;
    private string? error;

    protected override async Task OnInitializedAsync()
    {
        try
        {
            products = await Factory.CreateClient("shop")
                .GetFromJsonAsync<List<Product>>("api/products");
        }
        catch (HttpRequestException)
        {
            error = "We could not load the products. Try again.";
        }
    }
}
```

Treat the three states: loading, ready and error. The network of the customer fails, and this is normal.

### "Failed to fetch", but the API answered 200

This was the most confusing result:

| Call | What the API saw | What the client received |
|---|---|---|
| `GET` | It ran, and answered **200** | `TypeError: Failed to fetch` |
| `POST` with JSON | Only an `OPTIONS`, 405 | `TypeError: Failed to fetch` |

The browser blocks a site from reading the answer of another address, unless that address allows it. The name of this is CORS. The API allows it like this:

```csharp
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.WithOrigins("https://shop.com").AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();
app.UseCors();
```

After this, `GET` gave 200 and `POST` gave 201.

- The origin must be **exactly** the same. I opened the site by `localhost` instead of `127.0.0.1`, and it was blocked again.
- The C# does not know the reason. Look at the console of the browser (F12): it says "blocked by CORS policy".
- CORS protects the **user of the browser**. It does not protect your API: the first `GET` of the table ran entirely.

More details in [CORS for SPA and WebAssembly](cors-for-spa-and-wasm-clients).

### The JSON that starts with `<`

I called `api/products` using the common `HttpClient`, which points to the site itself:

```text
JsonException: ExpectedStartOfValueNotFound, < Path: $ | LineNumber: 0
```

This `<` is from `<!DOCTYPE html>`. The address does not exist on the site, so it delivered `index.html`, with code 200. When you see this error, check **the address** before the JSON.

### The size of the box

| Project almost empty, published | Download on the first visit |
|---|---|
| .NET 10 | 2,350 KB |
| .NET 11 | 2,586 KB |

On my machine this took 0.4 seconds. On a phone with a bad network, it is several. On the next visits, the browser has already kept it.

To make it lighter:

- always publish in `Release`: .NET takes out what is not used, and compresses it;
- if the site has only one language, `<InvariantGlobalization>true</InvariantGlobalization>` takes out a little more;
- [lazy loading](https://learn.microsoft.com/aspnet/core/blazor/webassembly-lazy-load-assemblies) downloads a large library only on the page that uses it.

Test the **published** version. What .NET takes out may be missing for code that uses reflection, and this does not appear with `dotnet run`.

### Do I need WebAssembly?

| Yes | No |
|---|---|
| It needs to work without internet | It is a site of reading |
| A lot of interaction, with thousands of people | The first visit needs to be fast |
| The API already exists | An internal system with few users |

## Trade-offs

- **The server gets light, and the first visit gets heavy.**
- **The version of the client stays old.** Somebody with the page open since yesterday calls the API with the code of yesterday. Do not break the old calls at once.
- **It is harder to investigate errors.** The error happens on the computer of the other person. Send it to your server.

## Documentation Links

- [Call a web API from an ASP.NET Core Blazor app, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/call-web-api) (doc)
- [Host and deploy ASP.NET Core Blazor WebAssembly, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/host-and-deploy/webassembly/) (doc)
- [Lazy load assemblies in ASP.NET Core Blazor WebAssembly, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/webassembly-lazy-load-assemblies) (doc)
- [Enable Cross-Origin Requests (CORS) in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/cors) (doc)
- [Configure the Trimmer for ASP.NET Core Blazor, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/host-and-deploy/configure-trimmer) (doc)
- [ASP.NET Core Blazor globalization and localization, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/globalization-localization) (doc)
