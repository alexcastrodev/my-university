---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have a search with a filter of thirty fields. Which verb to use?

| | Accepts a body? | Can be repeated without fear? |
|---|---|---|
| `GET` | No | Yes |
| `POST` | Yes | No |
| **`QUERY`** | **Yes** | **Yes** |

`QUERY` is a new method of HTTP, published in 2026 ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008)). It says: "I have a body, but I only want to read".

The difference appears when a server redirects. I sent both to the same address:

```text
302 with POST    arrived as GET, without the filter
302 with QUERY   arrived as QUERY, with the filter
```

This lesson shows how to use it in .NET, and where it does not work yet.

## Use Cases

- A search with a large filter, in JSON.
- Readings between services that are yours.
- Understanding what this method is when you find it.

## Deep Dive

I ran the examples on .NET 10.0.16 and 11.0.1.

### In the server

There is no `MapQuery`. Use `MapMethods`:

```csharp
app.MapMethods("/products", ["QUERY"], ([FromBody] ProductFilter filter, Catalog catalog) =>
    catalog.Search(filter));
```

It works on .NET 10 too. The errors come out right alone:

| Request | Answer |
|---|---|
| Body that is not JSON | 415 |
| `GET` on the same address | 405, with `Allow: QUERY` |

### In the client

```csharp
var request = new HttpRequestMessage(new HttpMethod("QUERY"), "/products")
{
    Content = JsonContent.Create(filter)
};
var answer = await http.SendAsync(request);
```

On .NET 11, you can write `HttpMethod.Query`.

### It is a promise

Nobody checks whether your route only reads. But whoever receives a `QUERY` believes in it, and can repeat it: the resilience library of .NET, configured to not repeat dangerous methods, repeated the `QUERY` and not the `POST`. **Never record anything in this route.**

### Cache

It should be possible to keep the answer, but .NET does not do it alone. With `.CacheOutput()`, two equal requests ran my route **twice**.

If you need it, write a policy that includes the body in the key:

```csharp
public async ValueTask CacheRequestAsync(OutputCacheContext context, CancellationToken ct)
{
    var request = context.HttpContext.Request;
    if (request.Method != "QUERY") return;

    request.EnableBuffering();
    var hash = Convert.ToHexString(await SHA256.HashDataAsync(request.Body, ct));
    request.Body.Position = 0;                              // so that the route can read it

    context.CacheVaryByRules.VaryByValues["body"] = hash;   // a different filter, a different answer
    context.EnableOutputCaching = context.AllowCacheLookup = context.AllowCacheStorage = true;
}
```

Without the hash of the body, two different filters would receive the same answer.

### From the browser

It always asks for permission first (*preflight*). Put the method in the CORS:

```csharp
policy.WithOrigins("https://shop.com")
      .WithMethods("GET", "QUERY")
      .WithHeaders("Content-Type");
```

### Why wait a little

Between the client and you there may be a proxy, a firewall or a CDN that does not know `QUERY`, and refuses it. I did not test these cases. So:

- **Between services that are yours**: you can use it, after testing the path.
- **In a public API**: continue with `POST /products/search`, and offer `QUERY` as an extra.

## Trade-offs

- **If the filter fits in the URL, `GET` is better**: it can be saved in the favorites, and all the caches understand it.
- **The filter does not appear in the access log**, because it is in the body. It is good for privacy, and bad for investigating.
- **OpenAPI only knows `QUERY` since version 3.2**: tools that generate clients may not understand it.

## Lab

In this lab you get a small catalog API that already searches with `POST /products/search`, and you add the `QUERY` version of it. The core idea is to see that the method is a first-class citizen in ASP.NET Core 11 and `HttpClient` without any shortcut, and to cover the parts that are not automatic: discovery, CORS and caching. The lab targets `net11.0`, so it needs the .NET 11 SDK.

**The scenario**

The tests use `WebApplicationFactory<Program>` and `HttpClient` with `HttpMethod.Query`.

- `Catalog.cs`: five products, `Search(filter)` and a counter of how many times a search really ran.
- `Program.cs`: `GET /products`, the old `POST /products/search`, and TODO comments where the new code goes.
- `ProductsClient.cs`: a typed client with a `SearchAsync` to implement.
- `QueryCachePolicy.cs`: the output cache policy that lets `QUERY` in and varies by body hash (already written).

**What you will do, step by step**

1. **Map QUERY (TODO-00).** Use `MapMethods("/products", [HttpMethods.Query], ...)` with a `ProductFilter` read from the body, and check that a text body gives `415` and an empty one `400`.
2. **Advertise it (TODO-01).** Send `Accept-Query: application/json` on `GET /products` and on the `QUERY` response.
3. **Open CORS (TODO-02).** Register the `spa` policy with `GET` and `QUERY` and the `Content-Type` header, so the preflight passes.
4. **Call it (TODO-03).** Implement `ProductsClient.SearchAsync` with `HttpMethod.Query` and `JsonContent`.

**How you know you are done**

`dotnet test` is all green. You should be able to say why `GET` with a body is not an option, what a proxy may do with a safe and idempotent method that it cannot do with `POST`, and why the preflight is unavoidable.

**Optional challenges**

- **TODO-04:** register the provided `QueryCachePolicy`, add `UseOutputCache()` and `.CacheOutput("query")`. The last test checks that the same body runs the filter once. Then try `.CacheOutput()` without the policy and see the default refuse `QUERY`.

**Prerequisites:** minimal APIs, `WebApplicationFactory`, the idea of safe and idempotent methods, and the .NET 11 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The starter compiles and every test fails until you do the TODOs in `Program.cs` and `ProductsClient.cs`.

## Documentation Links

- [The HTTP QUERY Method, RFC 10008](https://www.rfc-editor.org/info/rfc10008) (doc)
- [What's new in ASP.NET Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11?view=aspnetcore-11.0) (doc)
- [Minimal APIs, route handlers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/route-handlers) (doc)
- [Output caching middleware, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/output) (doc)
- [Enable CORS in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/cors) (doc)
- [HTTP semantics, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110) (doc)
- [OpenAPI Specification 3.2.0](https://spec.openapis.org/oas/v3.2.0.html) (doc)
