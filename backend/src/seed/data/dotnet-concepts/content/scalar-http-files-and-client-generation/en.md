---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I asked a tool to write the client of my API. Two routes return the same game, but the code came out different:

```csharp
Task<Stream?> GetAsync(...)    // /vague/1
Task<Game?>   GetAsync(...)    // /clear/1
```

The first one is almost useless: you need to read the bytes and guess the format. The tool did not make a mistake. The [OpenAPI document](openapi-document-generation) of that route did not say what comes in the answer.

This lesson shows three things that you gain when the document is good: a page to test, a file of requests, and a ready client.

## Use Cases

- Letting other people try the API without installing anything.
- Keeping request examples together with the code.
- Not writing by hand the classes that call a service.

## Deep Dive

I used Scalar 2.21 and Kiota 1.40.

### A page to test: Scalar

```bash
dotnet add package Scalar.AspNetCore
```

```csharp
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference();     // open /scalar
}
```

It lists the routes, shows the examples, and lets you send requests. The files come from your own application, without depending on another site.

Since .NET 9, the template no longer brings Swagger UI. If you prefer it, it can still be installed.

### Requests in a file: .http

```http
@host = http://localhost:5000

### List
GET {{host}}/games

### Create
POST {{host}}/games
Content-Type: application/json

{ "name": "Shogi" }
```

Visual Studio, Rider and VS Code (with an extension) show a button to send each one. As it is text, it goes to Git, and serves as an example for whoever arrives.

For other environments, there is the `http-client.env.json`:

```json
{
  "dev":     { "host": "http://localhost:5000" },
  "staging": { "host": "https://staging.example.com" }
}
```

**Never put a password in these files.** In Visual Studio, use `http-client.env.json.user`, and put it in the `.gitignore`.

### A ready client: Kiota

```bash
dotnet tool install --global Microsoft.OpenApi.Kiota
kiota generate -l CSharp -d v1.json -o Client -c GamesClient -n Games
```

My API of four routes became 8 files. With the package `Microsoft.Kiota.Bundle`, you use it like this:

```csharp
var adapter = new HttpClientRequestAdapter(new AnonymousAuthenticationProvider())
{
    BaseUrl = "http://localhost:5000"
};
var client = new GamesClient(adapter);

var all = await client.Games.GetAsync();
```

The address becomes a sequence of properties, and the editor completes them. Kiota also generates TypeScript, Python, Java, Go and others.

On a machine with **only** .NET 11, Kiota 1.40 did not start: it asked for an earlier version of the runtime.

### If something came out bad

Do not change the generated code: it will be overwritten. Fix the API and generate it again:

| You see in the client | What is missing in the API |
|---|---|
| `Stream` | Saying the type of the answer, with `TypedResults` or `Produces<T>()` |
| A generic exception on a 404 | `.ProducesProblem(404)` |

### Is it worth generating?

- **Many routes, or various languages**: yes.
- **Two calls to a service**: an [HttpClient](httpclient-and-ihttpclientfactory) of ten lines is simpler.

## Trade-offs

- **The client gets old.** If the API changes and nobody generates it again, it compiles and fails when running. Generate it in the CI.
- **Almost everything comes as optional** (`int?`, `string?`), even what the API always sends. You need to check.
- **A documentation page shows all your routes.** In production, close it or ask for a login.

## Documentation Links

- [Use the generated OpenAPI documents, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/using-openapi-documents) (doc)
- [Use .http files in Visual Studio 2022, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/test/http-files) (doc)
- [Welcome to Kiota, Microsoft Learn](https://learn.microsoft.com/en-us/openapi/kiota/overview) (doc)
- [Install Kiota, Microsoft Learn](https://learn.microsoft.com/en-us/openapi/kiota/install) (doc)
- [Tutorial: Create a Minimal API with ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/min-web-api) (doc)
- [Get started with NSwag and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/getting-started-with-nswag) (doc)
