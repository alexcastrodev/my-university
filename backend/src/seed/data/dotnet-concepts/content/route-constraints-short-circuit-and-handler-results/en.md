---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Two routes that expect a number, called with `abc`:

```csharp
app.MapGet("/a/{id:int}", (int id) => id);     // GET /a/abc -> 404
app.MapGet("/b/{id}", (int id) => id);         // GET /b/abc -> 400
```

In the first one, the route says "I only accept numbers". `abc` is not one, so this route does **not exist** for it. In the second, the route exists, and the value is wrong.

For the client, the 400 is more useful: it says that they made a mistake. This lesson shows when to use the `:int`, and other details between the URL and the answer.

## Use Cases

- Having `/games/12` and `/games/zelda` in different routes.
- Answering a health check without filling the log.
- Knowing why a route answered text, and not JSON.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### When to use a restriction

To **choose** between similar routes:

```csharp
app.MapGet("/games/{id:int}", (int id) => "by id");
app.MapGet("/games/{slug}", (string slug) => "by name");
```

```text
GET /games/12       by id
GET /games/zelda    by name
```

And not to validate data. For this, use [validation](input-validation-in-minimal-apis), which explains the error.

| Restriction | Accepts |
|---|---|
| `int`, `guid`, `bool`, `datetime` | That type |
| `alpha` | Only letters from A to Z |
| `length(3)`, `min(1)`, `range(1,5)` | That size or value |
| `regex(^\\d{{3}}$)` | What matches |

In the `regex`, write the braces doubled. It is difficult to read: use it rarely.

### Answering without passing through the rest

A health check is called every few seconds, and does not need a log nor a login:

```csharp
app.MapGet("/health", () => "ok").ShortCircuit();
app.MapShortCircuit(404, "favicon.ico", "robots.txt");
```

I put a counter in a [middleware](middleware-pipeline-and-program-cs). It counted **zero** in these requests: they were answered before.

Do not use this in a route that needs a login: there is no login in the shortcut. If you add `RequireAuthorization()`, it gives 500.

### What does each return become?

| Return | Answer |
|---|---|
| `"42"` | Text: `42` |
| `42` | **JSON**: `42` |
| An object | JSON |
| A null object | 200, with the text `null` |
| A null `string` | **500** |

The null is the most common trap. If something may not exist, say so:

```csharp
app.MapGet("/games/{id}", async (int id, StoreDb db) =>
    await db.Games.FindAsync(id) is { } game ? Results.Ok(game) : Results.NotFound());
```

### Saying which are the possible answers

`Results` can be anything, and the documentation of the API does not know what to show. `TypedResults` says it:

```csharp
app.MapGet("/games/{id}", async Task<Results<Ok<Game>, NotFound>> (int id, StoreDb db) =>
    await db.Games.FindAsync(id) is { } game ? TypedResults.Ok(game) : TypedResults.NotFound());
```

Now, returning something that is not in the list does not compile, and OpenAPI shows the 200 and the 404 alone.

## Trade-offs

- **A restriction hides the reason of the error**: the client receives a 404 and thinks that the address is wrong.
- **`ShortCircuit` also skips the security headers and CORS.** Use it only in what is public and simple.
- **`Results<...>` leaves the line long.** It is worth it in public APIs, where the documentation matters.

## Documentation Links

- [Routing in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/routing) (doc)
- [Create responses in Minimal API applications, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/responses) (doc)
- [Parameter binding in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding) (doc)
- [Route handler delegates in Minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/route-handlers) (doc)
- [Handle errors in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/handle-errors) (doc)
