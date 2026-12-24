---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You publish a new version of your API, and it enters the air immediately. The application on your customer's cell phone, no: it may stay months without being updated.

I made two changes in the same answer and read both with an old client:

| Change | Old client |
|---|---|
| I added a field | Continued working |
| `"total": 10.5` became `"total": { "amount": 10.5, "currency": "EUR" }` | **`JsonException`** |

For the second change, you need the two versions in the air, side by side. It is like the pharmacy that sells the new packaging, but still accepts the old prescription for a while.

## Use Cases

- Changing the type or the name of a field, or removing one, without breaking who already uses it.
- Warning customers that a version will be turned off, and when.
- Starting to version an API that already exists.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with version 10.2 of the package. It is a package of the .NET Foundation, and does not come with ASP.NET Core.

### Do you need a new version?

| Change | Needs one? |
|---|---|
| A new field in the answer | No |
| A new optional field in the request | No |
| Removing or renaming a field | **Yes** |
| Changing the type or the meaning | **Yes** |
| Making an optional field required | **Yes** |

Each version is more code to maintain. The cheapest one is the one you did not create: many times, a new field **beside** the old one solves it.

### Two versions at the same time

```bash
dotnet add package Asp.Versioning.Http
```

```csharp
builder.Services.AddProblemDetails();
builder.Services.AddApiVersioning(o => o.ReportApiVersions = true);

var app = builder.Build();
var orders = app.NewVersionedApi("Orders");
var v1 = orders.MapGroup("/orders").HasDeprecatedApiVersion(1.0);
var v2 = orders.MapGroup("/orders").HasApiVersion(2.0);

v1.MapGet("/{id:int}", (int id) => new { id, total = 10.5m });
v2.MapGet("/{id:int}", (int id) => new { id, total = new { amount = 10.5m, currency = "EUR" } });
```

```text
GET /orders/7?api-version=1.0   ->  { "id": 7, "total": 10.5 }
GET /orders/7?api-version=2.0   ->  { "id": 7, "total": { "amount": 10.5, "currency": "EUR" } }
GET /orders/7                   ->  400, ApiVersionUnspecified
GET /orders/7?api-version=3.0   ->  400, UnsupportedApiVersion
```

With controllers, the package is `Asp.Versioning.Mvc`, and the version goes in `[ApiVersion(2.0)]`.

### Where does the version go?

| Where | Example | Note |
|---|---|---|
| In the query | `?api-version=2.0` | The default |
| In the path | `/v2/orders/7` | Easy to see and to test |
| In a header | `X-Version: 2.0` | Clean address, but nobody sees it |

Choose **one**, and use it in the whole API. In the path:

```csharp
builder.Services.AddApiVersioning(o => o.ApiVersionReader = new UrlSegmentApiVersionReader());

var app = builder.Build();
var v2 = app.NewVersionedApi("Orders")
    .MapGroup("/v{version:apiVersion}/orders")
    .HasApiVersion(2.0);
```

In the path, an unknown version gives an empty 404, without explaining. In the query, the 400 explains the reason.

### Turning off the old one

First, warn. Version 1 is already marked with `HasDeprecatedApiVersion`. Add a date:

```csharp
builder.Services.AddApiVersioning(o =>
{
    o.ReportApiVersions = true;
    o.Policies.Sunset(1.0).Effective(2027, 6, 30)
        .Link("https://example.com/v2").Title("Guide").Type("text/html");
});
```

Whoever calls version 1 begins to receive:

```http
api-deprecated-versions: 1.0
Sunset: Wed, 30 Jun 2027 00:00:00 GMT
Link: <https://example.com/v2>; rel="sunset"; title="Guide"; type="text/html"
```

The date is **only a warning**. In a test with a date in the past, version 1 continued answering 200. The one that turns it off is you, by removing the code.

Before that, count who still uses it. Without this number, you turn it off in the dark.

### An API that already exists

Your customers do not send any version. Consider them all as 1.0:

```csharp
builder.Services.AddApiVersioning(o =>
{
    o.AssumeDefaultVersionWhenUnspecified = true;
    o.DefaultApiVersion = new ApiVersion(1, 0);
});
```

I called without a version, and received the old answer. Do not make the default the newest version: each release would break who does not say which one they want.

### What does not need a version

A route created directly in `app`, such as `/health`, stays out of this. It answered 200 without any version.

## Trade-offs

- **Each living version costs**: tests, corrections and security in all of them.
- **Do not copy the whole code.** Keep one business rule, and let each version only change the format of the answer.
- **For an API that only your site uses**, and that goes up together with it, you usually do not need versions.

## Documentation Links

- [ASP.NET API Versioning repository, GitHub](https://github.com/dotnet/aspnet-api-versioning) (doc)
- [API Version Reader, ASP.NET API Versioning Documentation](https://dotnet.github.io/aspnet-api-versioning/aspnet-core/config/reader.html) (doc)
- [Error Responses, ASP.NET API Versioning Documentation](https://dotnet.github.io/aspnet-api-versioning/aspnet-core/errors.html) (doc)
- [Version Policies, ASP.NET API Versioning Documentation](https://dotnet.github.io/aspnet-api-versioning/aspnet-core/version-policies.html) (doc)
- [API Documentation, ASP.NET API Versioning Documentation](https://dotnet.github.io/aspnet-api-versioning/aspnet-core/docs/overview.html) (doc)
- [Generate OpenAPI documents, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/aspnetcore-openapi?view=aspnetcore-10.0) (doc)
