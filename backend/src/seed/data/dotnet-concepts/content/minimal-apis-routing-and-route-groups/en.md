---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In a **minimal API**, you connect a URL to a method, and that is it:

```csharp
var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

app.MapGet("/games/{id}", (int id) => $"Game {id}");

app.Run();
```

Nobody said where the `id` comes from: ASP.NET Core discovered it alone. When it discovers wrong, it is strange. I added **one** route with a mistake to an application that worked:

| Request | Before | After |
|---|---|---|
| The new route | - | 500 |
| The other routes, which I did not touch | 200 | **500** |

This lesson shows the rules that it uses, and how to organize many routes.

## Use Cases

- Creating a small API with little code.
- Dividing a `Program.cs` that grew too much.
- Requiring login in all the routes of a resource, in one place.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with the same results.

### Where does each parameter come from?

```csharp
app.MapGet("/games/{id}", (int id) => ...);        // from the path
app.MapGet("/games", (string? genre) => ...);      // from ?genre=rpg
app.MapPost("/games", (CreateGame data) => ...);   // from the JSON of the body
app.MapGet("/count", (StoreDb db) => ...);         // from the registered services
```

It looks in this order: is the name in the path? Is it a simple type, such as a number or a text? Is it a registered service? If it is nothing of this, it must be the **body**.

### The mistake that broke everything

A `GET` has no body. So, this is an error:

```csharp
app.MapGet("/search", (Filter filter) => ...);     // Filter is a class
app.MapGet("/report", (IReports reports) => ...);  // I forgot to register IReports
```

```text
InvalidOperationException: Body was inferred but the method does not allow inferred body parameters.
```

Notice the second line: the error speaks of **body**, but the problem is a service that was not registered. And as the routes are assembled together, in the first request, **all** of them fail.

For the first line, use `[AsParameters]`, which reads each property from the URL.

### What does it answer when the value is wrong?

| Request | Route | Answer |
|---|---|---|
| `/a/abc` | `/a/{id}`, with `int id` | 400 |
| `/b/abc` | `/b/{id:int}` | **404** |
| `/p` | `(int page)` | 400 |
| `/p` | `(int page = 1)` | 200, with 1 |

And the order in which you write the routes does not matter: with `/s/{id}` registered **before** `/s/search`, the request `/s/search` went to the right one. The most specific wins.

### Organizing: one group for each resource

```csharp
public static class GamesEndpoints
{
    public static void MapGames(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/games").WithTags("Games");

        group.MapGet("/{id}", GetGame).WithName("GetGame");
        group.MapPost("/", CreateGame);
        group.MapDelete("/{id}", DeleteGame);
    }

    static async Task<IResult> GetGame(int id, StoreDb db) { /* ... */ }
}
```

In `Program.cs`, one line remains: `app.MapGames();`.

The `/games` is written only once. And what you add to the group is valid for all its routes, such as `group.RequireAuthorization()`.

### Giving a name to a route

After creating a game, it is good to say where it is. With the name, you do not write the URL by hand:

```csharp
return Results.CreatedAtRoute("GetGame", new { id = game.Id }, details);
```

```text
201 Created
Location: http://localhost:5005/games/1
```

Put the name in a constant. I typed it wrong, and it compiled: it only gave 500 when running.

## Trade-offs

- **Less code than controllers, and less rules**: nobody forces you to organize it. Use one file for each resource from the start.
- **If the function passes some 5 lines**, take it out to a method. It is easier to read and to test.
- **Test at least one request in each build**: it would be enough to catch the error that breaks everything.

## Lab

In this lab you get a games API that starts but maps no endpoints: `MapGamesEndpoints` exists and is empty, and `Program` calls it directly at the root. Your job is to build the endpoints one at a time, each exercising a different binding source, and to group them in a route group. The core idea is to feel how Minimal APIs decide where each parameter comes from (route, query, body, service), how a route name lets a `201` point at the created resource, and how a group shares a prefix and metadata.

**The scenario**

A game store with an in-memory `GameStore` that already starts with three games. The tests start the API in memory with `WebApplicationFactory<Program>` and check the URL space, the bound values and the metadata the group attaches.

- `Program.cs`: registers `GameStore` as a singleton and calls `app.MapGamesEndpoints()`.
- `GamesEndpoints.cs`: the `IEndpointRouteBuilder` extension where the endpoints live, each TODO with its rule in a comment.
- `GameStore.cs`: `Game`, `CreateGameRequest` and the store, with `Add`, `Search` and `Count`.

**What you will do, step by step**

1. **Prefix everything with `/api` (TODO-00).** In `Program.cs`, map the games endpoints inside an `/api` route group, without touching the paths inside `GamesEndpoints`. After that `/games` at the root must be a 404.
2. **Create the `/games` group (TODO-01).** In `GamesEndpoints`, create a group for `/games` tagged `Games`. Every endpoint below is mapped on it, with relative paths.
3. **Bind the query string (TODO-02).** `GET /` receives `genre` (optional) and `page` (default 1) and returns `Results.Ok(new { genre, page })`.
4. **Bind the route id (TODO-03).** `GET /{id}` with an integer constraint, so `/games/abc` is a 404 and not a 400. Return `Results.Ok(new { kind = "byId", id })` and give the route the name `GetGameEndpointName`.
5. **Make the literal beat the parameter (TODO-04).** `GET /search` binds `q` from the query and uses `GameStore.Search`, returning `Results.Ok(new { kind = "search", results })`. Make sure `/{id}` does not swallow it.
6. **Inject a service (TODO-05).** `GET /count` receives the `GameStore` from the container and returns `Results.Ok(new { total = store.Count })`.
7. **Create with a Location (TODO-06).** `POST /` receives a `CreateGameRequest` from the body, adds it to the store and answers 201 with a `Location` header that points at the named route.

**How you know you are done**

`dotnet test` is all green. You should be able to explain where each parameter of each handler comes from, why `/api/games/abc` is a 404, and why the `201`'s `Location` is built from the route name instead of a hand-written string.

**Optional challenges**

- **TODO-07:** remove the `:int` constraint from `/{id}` and request `/api/games/abc`. What status do you get, and why is it different from a 404?
- **TODO-08:** change the `count` handler to a `GET` with a complex type parameter and call it. Read the exception and explain why the app started fine.

**Prerequisites:** C# lambdas and extension methods, HTTP verbs and status codes, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The app compiles in the starter state, and the tests fail until you map each endpoint following the TODO comments.

## Documentation Links

- [Minimal APIs overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/overview) (doc)
- [Route handlers in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/route-handlers) (doc)
- [Parameter binding in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding) (doc)
- [Routing in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/routing) (doc)
- [Filters in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/min-api-filters) (doc)
