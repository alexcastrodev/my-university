---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

This route needs a service. I forgot to register it:

```csharp
app.MapPost("/orders", (PriceService prices) => ...);
```

| Request | Answer |
|---|---|
| Without a body | 400, without an explanation |
| With the body `{}` | **200. It ran, with an empty service** |

As .NET did not find the service, it thought that the parameter was the JSON of the body, and created one from the `{}`. (The basic rules are in [another lesson](minimal-apis-routing-and-route-groups).)

This lesson shows how to say exactly where each thing comes from, and how to run code before and after a route.

## Use Cases

- Receiving `/map?p=12.3,10.1` already as a point.
- Reducing a method with eight parameters.
- Applying the same rule to many routes.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### Say where it comes from

```csharp
app.MapPost("/orders", (
    [FromBody] CreateOrder order,
    [FromHeader(Name = "X-Tenant")] string tenant,
    [FromServices] PriceService prices) => ...);
```

With `[FromServices]`, the forgotten service gives **500** right away, and the log says which one is missing. It is better than a wrong price.

### Many parameters in only one

```csharp
public record SearchRequest(
    [FromRoute] string Category,
    [FromQuery] int Page,
    [FromHeader(Name = "X-Tenant")] string Tenant);

app.MapGet("/search/{category}", ([AsParameters] SearchRequest r) => r.ToString());
```

```text
GET /search/books?page=3    X-Tenant: acme
SearchRequest { Category = books, Page = 3, Tenant = acme }
```

### Your own type

Create a `TryParse` in it:

```csharp
public readonly record struct Point(double X, double Y)
{
    public static bool TryParse(string? text, IFormatProvider? format, out Point point)
    {
        point = default;
        if (text?.Split(',') is not [var a, var b]) return false;
        if (!double.TryParse(a, format, out var x) || !double.TryParse(b, format, out var y)) return false;
        point = new(x, y);
        return true;
    }
}

app.MapGet("/map", (Point p) => $"{p.X} | {p.Y}");
```

| Request | Answer |
|---|---|
| `/map?p=1.5,2` | `1.5 \| 2` |
| `/map?p=1.5` | 400 |

Use the `format` that you receive. With it, `1.5` is always one and a half, even on a server configured in Portuguese.

### Lists

`/arr?ids=1&ids=2` fills an `int[] ids`. Careful: without any `ids`, the list comes **empty**, and not as an error.

### Filters: before and after the route

```csharp
var games = app.MapGroup("/games").AddEndpointFilter(async (context, next) =>
{
    // before
    var result = await next(context);
    // after
    return result;
});
```

With one filter in the group and another in the route, the order was:

```text
group> filter> route <filter <group
```

To refuse, return an answer without calling `next`:

```csharp
app.MapPost("/games", (CreateGame data) => ...)
   .AddEndpointFilter(async (context, next) =>
   {
       var data = context.Arguments.OfType<CreateGame>().First();
       return data.Name.Contains('<')
           ? Results.Problem("Invalid name.", statusCode: 422)
           : await next(context);
   });
```

### The filter runs even with an invalid value

I called `/filter/abc`, in a route that expects a number:

```text
400 Bad Request
X-Filter: saw 0
```

The filter ran, and received **zero**. Only later came the 400. So, do not record anything nor charge anybody in a filter before calling `next`.

### A filter or a middleware?

A filter sees the parameters already converted, and is valid for some routes. A [middleware](middleware-pipeline-and-program-cs) is valid for everything.

## Trade-offs

- **`TryParse` answers a 400 without an explanation.** If the client needs to know the reason, receive a `string` and convert it yourself.
- **Avoid `context.GetArgument<T>(2)`**: the number changes if somebody changes the order of the parameters. Look by type, as in the example.
- **Forms with login by cookie need protection against CSRF**: do not turn it off with `DisableAntiforgery()` only so that it works.

## Lab

In this lab you get an API with several half-built endpoints, and the first thing you notice is that all of them fail with 500, even the ones you did not touch. Your job is to find out why and then build the custom binders and a filter. The core idea is to understand how Minimal APIs bind handler parameters (route, query, header, services, body), how to extend binding with `TryParse` and `BindAsync`, how to expand a request type with `[AsParameters]` and how to run a rule around a whole group with an endpoint filter.

**The scenario**

A sample API with endpoints that exercise each binding source. The tests use `WebApplicationFactory<Program>`.

- `Program.cs`: maps `/map`, `/who`, `/search/{category}`, `/time` and an `/orders` group.
- `Point.cs`: `TryParse` for `/map?p=12.3,10.1`.
- `Caller.cs`: `BindAsync` for `/who`.
- `SearchRequest.cs`: a record used with `[AsParameters]`.
- `Clock.cs`: the service used by `/time`.
- `CreateOrder.cs` and `OrderValidationFilter.cs`: the order body and the filter that validates it.

**What you will do, step by step**

1. **Find the global 500 (TODO-00).** Read the log of the first request and register the missing service in `Program.cs`. A single handler with a bad signature takes down the whole application, which is why every endpoint fails.
2. **Make the `Clock` source explicit (TODO-01).** In `/time`, mark the parameter with an explicit source, so a forgotten registration can never fall through to the request body.
3. **Parse the `Point` (TODO-02).** In `Point.TryParse`, read `x,y` (two doubles separated by a comma) and return `false` when missing or malformed. Use the invariant culture so `12.3` works on any server.
4. **Bind the `Caller` (TODO-03).** In `Caller.BindAsync`, read the name from the `X-Caller` header, falling back to the `caller` query key. Return `null` (a 400) when neither has a value. Do not throw: it would become a 500.
5. **Give each property a source (TODO-04).** In `SearchRequest`, `Category` comes from the route, `Page` from the query string and `Tenant` from the `X-Tenant` header.
6. **Write and attach the filter (TODO-05 and TODO-06).** In `OrderValidationFilter`, return `Results.ValidationProblem(...)` when `Name` is blank (key `name`) or `Quantity` is not positive (key `quantity`); otherwise replace argument 0 with a copy whose `Name` is trimmed, so the handler only sees clean data. Then attach the filter to the `/orders` group in `Program.cs`.

**How you know you are done**

`dotnet test` is all green. You should be able to explain why one broken handler takes down every endpoint, when a `BindAsync` yields a 400 instead of a 500 and why the filter runs before the handler.

**Optional challenges**

- **TODO-07:** remove the registration from TODO-00 and call `/time` with and without `[FromServices]`. Compare the status codes.
- **TODO-08:** add a `[FromHeader] int[]` parameter and send `X-Nums: 3, 4`. What happens when the header is missing?

**Prerequisites:** basic Minimal APIs and route groups, C# records and static members, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. In the starter state almost every test fails (even the ones for endpoints you have not touched yet), and the TODOs are marked in comments in the files.

## Documentation Links

- [Parameter binding in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding) (doc)
- [Filters in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/min-api-filters) (doc)
- [Antiforgery with Minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery) (doc)
- [What's new in ASP.NET Core 10, Minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Route handlers in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/route-handlers) (doc)
