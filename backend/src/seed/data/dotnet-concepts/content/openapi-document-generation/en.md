---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

These two routes do the same thing:

```csharp
app.MapGet("/vague/{id}", (int id) =>
    id == 1 ? Results.Ok(new Game(1, "Zelda", 1m)) : Results.NotFound());

app.MapGet("/clear/{id}", Api.Get);

public static class Api
{
    /// <summary>Gets a game by id.</summary>
    /// <param name="id">The game id.</param>
    public static Results<Ok<Game>, NotFound> Get(int id) =>
        id == 1 ? TypedResults.Ok(new Game(1, "Zelda", 1m)) : TypedResults.NotFound();
}
```

But .NET describes them like this:

| | `/vague` | `/clear` |
|---|---|---|
| Summary | None | "Gets a game by id." |
| Answer 200 | "OK", without saying what comes | A `Game` |
| Answer 404 | **Does not appear** | Appears |

This description is the **OpenAPI document**: a JSON that says everything that your API accepts and answers. Other programs read it to make a page of documentation, or to [generate a client](scalar-http-files-and-client-generation).

This lesson shows how to generate it, and how to make it good.

## Use Cases

- Letting the front end see the API without reading your code.
- Generating the types of the client automatically.
- Noticing in the review that somebody changed the contract.

## Deep Dive

I ran everything with the package `Microsoft.AspNetCore.OpenApi` 10.0.16 and 11.0.1.

### Turning it on

```csharp
builder.Services.AddOpenApi();

var app = builder.Build();
if (app.Environment.IsDevelopment())
    app.MapOpenApi();        // /openapi/v1.json
```

The `if` is yours: without it, the document is also open in production. If the API is not public, keep it.

### How to say the answers

`Results.Ok(...)` can be anything, and .NET does not guess. There are two ways:

- **`TypedResults`**, as in `/clear`. The compiler checks it.
- **`.Produces<Game>()`** and `.ProducesProblem(404)` on the route. Nobody checks it.

### Comments become documentation

Turn it on in the project:

```xml
<GenerateDocumentationFile>true</GenerateDocumentationFile>
```

Now `/// <summary>` appears in the document. But only in **methods with a name**: in a lambda, inside the `MapGet`, the comment is lost. There, use `.WithSummary("...")`.

### The rule that disappeared

I put the same limit in two properties of a record:

```csharp
public record CreateGame(
    [Required, StringLength(50)] string Name,
    [property: StringLength(50)] string Name2);
```

```json
"name":  { "type": "string" },
"name2": { "maxLength": 50, "minLength": 0, "type": "string" }
```

In a record, the attribute goes to the **parameter** of the constructor, and the document reads the **property**. Write `property:`.

### The version of the format

| | .NET 10 | .NET 11 |
|---|---|---|
| Default | 3.1 | **3.2** |

Some tools do not read 3.2 yet. If yours complains after updating, fix the version:

```csharp
builder.Services.AddOpenApi(o => o.OpenApiVersion = OpenApiSpecVersion.OpenApi3_1);
```

### Adjusting by hand

For what the code does not say, such as the title:

```csharp
builder.Services.AddOpenApi(o => o.AddDocumentTransformer((document, context, ct) =>
{
    document.Info.Title = "Game Store API";
    return Task.CompletedTask;
}));
```

There are also transformers for one operation and for one type.

### Keep the document in Git

With the package `Microsoft.Extensions.ApiDescription.Server`, `dotnet build` writes the JSON in a file. If it is in the repository, a change in the contract appears in the review, next to the code.

Careful: to generate it, the build **starts your application**. If it connects to the database when starting, the build will try too.

## Trade-offs

- **The document says what the code declares, and not what it does.** If you forget a 404, nobody warns you.
- **Prices appear as "number or text"**: .NET accepts `"10"` in the place of `10`, and the document says so. Some client generators do not like it.
- **Transformers break when changing versions**: the library below changed in .NET 10 and in 11. Write few.

## Lab

In this lab you get a games API with the endpoints already written, but no OpenAPI document served. Your job is to register the `Microsoft.AspNetCore.OpenApi` generator, serve `/openapi/v1.json` and then shape what it contains with endpoint metadata, transformers, exclusion and more than one named document. The core idea is to feel that the OpenAPI document is derived from the code, and that you control its content through metadata and transformers instead of writing the JSON by hand.

**The scenario**

The tests start the API in the `Development` environment, parse the served JSON with `System.Text.Json.Nodes` and check paths and properties, not the whole text (the generator output changes between versions).

- `Program.cs`: everything happens here. A `/games` group with `GET /{id}` (200 with `GameDto` or 404), `GET /` and `GET /legacy`, plus `GET /internal/health` and `GET /admin/stats` outside the group.
- `GameDto.cs`: the `GameDto(Id, Name, Price)` record used in the responses.

**What you will do, step by step**

1. **Serve the document (TODO-00).** Call `AddOpenApi` (document "v1") and `MapOpenApi`, so `/openapi/v1.json` answers. The options lambda is where TODO-02 and TODO-06 go.
2. **Describe an endpoint (TODO-01).** On `GET /games/{id}`, use endpoint metadata to give the summary "Gets a game by id", the operation name (operationId) "GetGame", the tag "Games" and typed responses: 200 with `GameDto` and 404.
3. **Customize the document (TODO-02).** Add a document transformer with title "Game Store API", version "2.0.0" and one server with url "https://api.example.com".
4. **Mark a single endpoint as deprecated (TODO-03).** On `GET /games/legacy`, use an operation transformer attached to the endpoint itself, so only it becomes `deprecated`.
5. **Hide without removing (TODO-04).** Keep `/internal/health` out of the document while the endpoint keeps working.
6. **Create a second document (TODO-05).** Register a document named "admin" and make `/admin/stats` appear only there. Remember that endpoints without a group name appear in every document.

**How you know you are done**

`dotnet test` is all green. You should be able to open `/openapi/v1.json` and `/openapi/admin.json` and explain where each piece of the JSON comes from, and why `/games` shows up in both documents while `/admin/stats` shows up in only one.

**Optional challenges**

- **TODO-06:** add a schema transformer that sets the description of every `decimal` to `Money in euros`. This enables the last test (the one with the `_Bonus` suffix).
- **TODO-07:** set `options.OpenApiVersion` to `OpenApiSpecVersion.OpenApi3_0` and compare how `price` and nullable properties are written in 3.0 and 3.1.

**Prerequisites:** Minimal APIs and route groups, endpoint metadata (the parameter binding lab) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. All the work is in `src/OpenApiLab/Program.cs`, where each TODO is marked in a comment next to the endpoint it affects; at first the tests fail because no document is served.

## Documentation Links

- [Generate OpenAPI documents, ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/aspnetcore-openapi) (doc)
- [Customize OpenAPI documents, transformers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/customize-openapi) (doc)
- [What's new in ASP.NET Core 10, OpenAPI, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0#openapi) (doc)
- [Use the generated OpenAPI documents, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/using-openapi-documents) (doc)
- [OpenAPI Specification v3.1.1](https://spec.openapis.org/oas/v3.1.1.html) (doc)
